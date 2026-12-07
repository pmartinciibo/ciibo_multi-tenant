import { withTransaction, isDuplicateKey } from '../db.js';
import { conflict, badRequest, notFound } from '../errors.js';
import { normalizeEmail, normalizePhone } from '../contact.js';
import { combineRights } from '../rights.js';
import { randomToken, sha256 } from '../security.js';

const USER_COLUMNS =
  'Id, Scope, ApplicationId, TenantId, EmailAddress, PhoneNumber, Status, IsPlatformManaged, FailedLoginCount, LockedUntil, CreatedAt, UpdatedAt';

export function createUserService({ db, clock, config }) {
  const now = () => clock.now();

  async function getById(id) {
    const [rows] = await db.query(`SELECT ${USER_COLUMNS} FROM platform_Users WHERE Id = ?`, [id]);
    return rows[0] || null;
  }

  // Finds a user by email or phone within the scope of the current host.
  async function findByIdentifier(ctx, identifier) {
    const column = identifier.kind === 'email' ? 'EmailAddress' : 'PhoneNumber';
    if (ctx.scope === 'Root') {
      const [rows] = await db.query(
        `SELECT ${USER_COLUMNS} FROM platform_Users WHERE Scope = 'Root' AND ScopeKey = 0 AND ${column} = ?`,
        [identifier.value],
      );
      return rows[0] || null;
    }
    if (ctx.scope === 'Tenant') {
      const [rows] = await db.query(
        `SELECT ${USER_COLUMNS} FROM platform_Users
         WHERE Scope = 'ApplicationTenant' AND ScopeKey = ? AND TenantId = ? AND ${column} = ?`,
        [ctx.application.Id, ctx.tenant.Id, identifier.value],
      );
      return rows[0] || null;
    }
    return null;
  }

  async function rolesFor(userId, tenantId) {
    const [rows] = await db.query(
      `SELECT r.Id, r.Name, r.Rights, r.Status FROM platform_ApplicationRoles ar
       JOIN platform_Roles r ON r.Id = ar.RoleId
       WHERE ar.UserId = ? AND ar.TenantId = ? ORDER BY r.Name`,
      [userId, tenantId],
    );
    return rows;
  }

  // The signed-in user as pages, APIs and applications see it.
  async function principal(user) {
    const roles = user.Scope === 'Root' ? [] : await rolesFor(user.Id, user.TenantId);
    return {
      id: user.Id,
      scope: user.Scope,
      isRoot: user.Scope === 'Root',
      applicationId: user.ApplicationId,
      tenantId: user.TenantId,
      email: user.EmailAddress,
      phone: user.PhoneNumber,
      status: user.Status,
      isPlatformManaged: Boolean(user.IsPlatformManaged),
      roles: roles.filter((r) => r.Status === 'Enabled').map((r) => r.Name),
      rights: combineRights(roles),
    };
  }

  async function recordFailedLogin(user) {
    const failures = user.FailedLoginCount + 1;
    if (failures >= config.limits.maxFailedLogins) {
      const lockedUntil = new Date(now().getTime() + config.limits.lockMinutes * 60_000);
      await db.query('UPDATE platform_Users SET FailedLoginCount = 0, LockedUntil = ? WHERE Id = ?', [lockedUntil, user.Id]);
      return { locked: true, lockedUntil };
    }
    await db.query('UPDATE platform_Users SET FailedLoginCount = ? WHERE Id = ?', [failures, user.Id]);
    return { locked: false };
  }

  async function recordSuccessfulLogin(user) {
    await db.query(
      `UPDATE platform_Users SET FailedLoginCount = 0, LockedUntil = NULL,
       Status = IF(Status = 'Invited', 'Active', Status) WHERE Id = ?`,
      [user.Id],
    );
  }

  function isLocked(user) {
    return Boolean(user.LockedUntil && new Date(user.LockedUntil) > now());
  }

  function normalizeContact({ email, phone }) {
    const emailAddress = email ? normalizeEmail(email) : null;
    const phoneNumber = phone ? normalizePhone(phone) : null;
    if (email && !emailAddress) throw badRequest('The email address is not valid.', 'InvalidEmail');
    if (phone && !phoneNumber) throw badRequest('The phone number is not valid.', 'InvalidPhone');
    if (!emailAddress && !phoneNumber) throw badRequest('An email address or phone number is required.', 'ContactRequired');
    return { emailAddress, phoneNumber };
  }

  async function validateRoleIds(connection, applicationId, roleIds) {
    if (!roleIds.length) return;
    const [rows] = await connection.query('SELECT Id FROM platform_Roles WHERE ApplicationId = ? AND Id IN (?)', [
      applicationId,
      roleIds,
    ]);
    if (rows.length !== new Set(roleIds).size) throw badRequest('One or more roles do not belong to this application.', 'InvalidRole');
  }

  // Creates a tenant user, assigns roles, and issues an invitation when one is asked for.
  async function createTenantUser({ application, tenant, email, phone, roleIds = [], invite = 'None', isPlatformManaged = false, connection }) {
    const { emailAddress, phoneNumber } = normalizeContact({ email, phone });
    if (invite === 'Email' && !emailAddress) throw badRequest('An email invitation needs an email address.', 'EmailRequired');
    if (invite === 'Text' && !phoneNumber) throw badRequest('A text invitation needs a phone number.', 'PhoneRequired');

    const run = async (conn) => {
      await validateRoleIds(conn, application.Id, roleIds);
      let token = null;
      let tokenHash = null;
      let expiresAt = null;
      if (invite !== 'None') {
        token = randomToken();
        tokenHash = sha256(token);
        expiresAt = new Date(now().getTime() + config.limits.invitationTtlHours * 3_600_000);
      }
      let result;
      try {
        [result] = await conn.query(
          `INSERT INTO platform_Users (Scope, ApplicationId, TenantId, EmailAddress, PhoneNumber, Status, IsPlatformManaged,
             InvitationTokenHash, InvitationExpiresAt)
           VALUES ('ApplicationTenant', ?, ?, ?, ?, 'Invited', ?, ?, ?)`,
          [application.Id, tenant.Id, emailAddress, phoneNumber, isPlatformManaged ? 1 : 0, tokenHash, expiresAt],
        );
      } catch (error) {
        if (isDuplicateKey(error)) throw conflict('A user with this email address or phone number already exists in this application.', 'UserExists');
        throw error;
      }
      for (const roleId of new Set(roleIds)) {
        await conn.query('INSERT INTO platform_ApplicationRoles (ApplicationId, TenantId, UserId, RoleId) VALUES (?, ?, ?, ?)', [
          application.Id,
          tenant.Id,
          result.insertId,
          roleId,
        ]);
      }
      return { userId: result.insertId, token, emailAddress, phoneNumber };
    };
    return connection ? run(connection) : withTransaction(db, run);
  }

  async function createRootUser({ email, phone }) {
    const { emailAddress, phoneNumber } = normalizeContact({ email, phone });
    try {
      const [result] = await db.query(
        "INSERT INTO platform_Users (Scope, EmailAddress, PhoneNumber, Status) VALUES ('Root', ?, ?, 'Active')",
        [emailAddress, phoneNumber],
      );
      return getById(result.insertId);
    } catch (error) {
      if (isDuplicateKey(error)) throw conflict('A root user with this email address or phone number already exists.', 'UserExists');
      throw error;
    }
  }

  async function listTenantUsers(tenantId, { offset, pageSize }) {
    const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM platform_Users WHERE TenantId = ?', [tenantId]);
    const [rows] = await db.query(
      `SELECT ${USER_COLUMNS} FROM platform_Users WHERE TenantId = ? ORDER BY Id LIMIT ? OFFSET ?`,
      [tenantId, pageSize, offset],
    );
    const [roleRows] = rows.length
      ? await db.query(
          `SELECT ar.UserId, r.Id, r.Name FROM platform_ApplicationRoles ar JOIN platform_Roles r ON r.Id = ar.RoleId
           WHERE ar.UserId IN (?)`,
          [rows.map((r) => r.Id)],
        )
      : [[]];
    const items = rows.map((row) => ({
      ...row,
      Roles: roleRows.filter((r) => r.UserId === row.Id).map((r) => ({ Id: r.Id, Name: r.Name })),
    }));
    return { items, total };
  }

  async function listRootUsers() {
    const [rows] = await db.query(`SELECT ${USER_COLUMNS} FROM platform_Users WHERE Scope = 'Root' ORDER BY Id`);
    return rows;
  }

  async function updateTenantUser({ application, tenantId, userId, roleIds, status }) {
    return withTransaction(db, async (conn) => {
      const [rows] = await conn.query('SELECT * FROM platform_Users WHERE Id = ? AND TenantId = ? FOR UPDATE', [userId, tenantId]);
      const user = rows[0];
      if (!user) throw notFound('User not found.', 'UserNotFound');
      if (status) {
        await conn.query('UPDATE platform_Users SET Status = ? WHERE Id = ?', [status, userId]);
        if (status === 'Disabled') await conn.query('DELETE FROM platform_Sessions WHERE UserId = ?', [userId]);
      }
      if (roleIds) {
        await validateRoleIds(conn, application.Id, roleIds);
        await conn.query('DELETE FROM platform_ApplicationRoles WHERE UserId = ? AND TenantId = ?', [userId, tenantId]);
        for (const roleId of new Set(roleIds)) {
          await conn.query('INSERT INTO platform_ApplicationRoles (ApplicationId, TenantId, UserId, RoleId) VALUES (?, ?, ?, ?)', [
            application.Id,
            tenantId,
            userId,
            roleId,
          ]);
        }
      }
      return user;
    });
  }

  async function setRootUserStatus(userId, status) {
    const [result] = await db.query("UPDATE platform_Users SET Status = ? WHERE Id = ? AND Scope = 'Root'", [status, userId]);
    if (!result.affectedRows) throw notFound('Root user not found.', 'UserNotFound');
    if (status === 'Disabled') await db.query('DELETE FROM platform_Sessions WHERE UserId = ?', [userId]);
  }

  async function deleteRootUser(userId) {
    const [result] = await db.query("DELETE FROM platform_Users WHERE Id = ? AND Scope = 'Root'", [userId]);
    if (!result.affectedRows) throw notFound('Root user not found.', 'UserNotFound');
  }

  // Consumes a single-use invitation token. Returns the user, or null when it is unknown, used or expired.
  async function consumeInvitation(token, ctx) {
    const tokenHash = sha256(token);
    return withTransaction(db, async (conn) => {
      const [rows] = await conn.query(
        `SELECT ${USER_COLUMNS}, InvitationExpiresAt, InvitationConsumedAt FROM platform_Users
         WHERE InvitationTokenHash = ? FOR UPDATE`,
        [tokenHash],
      );
      const user = rows[0];
      if (!user || user.InvitationConsumedAt || new Date(user.InvitationExpiresAt) <= now()) return null;
      if (user.ApplicationId !== ctx.application?.Id || user.TenantId !== ctx.tenant?.Id) return null;
      if (user.Status === 'Disabled') return null;
      await conn.query(
        "UPDATE platform_Users SET InvitationConsumedAt = ?, Status = 'Active', FailedLoginCount = 0, LockedUntil = NULL WHERE Id = ?",
        [now(), user.Id],
      );
      return { ...user, Status: 'Active' };
    });
  }

  async function reissueInvitation(userId) {
    const token = randomToken();
    const expiresAt = new Date(now().getTime() + config.limits.invitationTtlHours * 3_600_000);
    await db.query(
      'UPDATE platform_Users SET InvitationTokenHash = ?, InvitationExpiresAt = ?, InvitationConsumedAt = NULL WHERE Id = ?',
      [sha256(token), expiresAt, userId],
    );
    return token;
  }

  return {
    getById,
    findByIdentifier,
    rolesFor,
    principal,
    recordFailedLogin,
    recordSuccessfulLogin,
    isLocked,
    createTenantUser,
    createRootUser,
    listTenantUsers,
    listRootUsers,
    updateTenantUser,
    setRootUserStatus,
    deleteRootUser,
    consumeInvitation,
    reissueInvitation,
  };
}
