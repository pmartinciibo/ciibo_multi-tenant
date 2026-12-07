import { withTransaction, isDuplicateKey } from '../db.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { readManifest } from '../apps/registry.js';
import { PLATFORM_ROLES } from '../rights.js';

const EDITABLE = ['Name', 'DefaultUrl', 'SecondaryUrl', 'Status'];

// Roles a new application starts with: the platform's two, then the roles in its manifest.
export function rolesToSeed(manifest) {
  const seeded = new Map(PLATFORM_ROLES.map((role) => [role.name, role.rights]));
  for (const role of manifest?.roles || []) {
    if (!seeded.has(role.name)) seeded.set(role.name, Number(role.rights) || 0);
  }
  return [...seeded.entries()].map(([name, rights]) => ({ name, rights }));
}

export function createApplicationService({ db }) {
  async function list() {
    const [rows] = await db.query('SELECT * FROM platform_Applications ORDER BY Name');
    return rows;
  }

  async function get(id) {
    const [rows] = await db.query('SELECT * FROM platform_Applications WHERE Id = ?', [id]);
    return rows[0] || null;
  }

  // Registers an application. The folder apps/{FolderIdentifier}/ must exist with a manifest.json.
  async function register(values) {
    const manifest = readManifest(values.FolderIdentifier);
    if (!manifest) throw badRequest(`The folder apps/${values.FolderIdentifier}/ does not exist or has no manifest.json.`, 'AppFolderMissing');
    return withTransaction(db, async (conn) => {
      let result;
      try {
        [result] = await conn.query(
          `INSERT INTO platform_Applications (Name, Slug, DefaultUrl, SecondaryUrl, Status, FolderIdentifier)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [values.Name, values.Slug, values.DefaultUrl, values.SecondaryUrl || null, values.Status || 'Enabled', values.FolderIdentifier],
        );
      } catch (error) {
        if (isDuplicateKey(error)) throw conflict('That slug or URL is already registered.', 'ApplicationExists');
        throw error;
      }
      for (const role of rolesToSeed(manifest)) {
        await conn.query('INSERT INTO platform_Roles (ApplicationId, Name, Rights) VALUES (?, ?, ?)', [result.insertId, role.name, role.rights]);
      }
      const [rows] = await conn.query('SELECT * FROM platform_Applications WHERE Id = ?', [result.insertId]);
      return rows[0];
    });
  }

  async function update(id, values) {
    const sets = EDITABLE.filter((key) => values[key] !== undefined);
    if (sets.length) {
      try {
        const [result] = await db.query(
          `UPDATE platform_Applications SET ${sets.map((key) => `${key} = ?`).join(', ')} WHERE Id = ?`,
          [...sets.map((key) => values[key]), id],
        );
        if (!result.affectedRows) throw notFound('Application not found.', 'ApplicationNotFound');
      } catch (error) {
        if (isDuplicateKey(error)) throw conflict('That URL is already registered.', 'ApplicationExists');
        throw error;
      }
    }
    return get(id);
  }

  async function listRoles(applicationId) {
    const [rows] = await db.query('SELECT * FROM platform_Roles WHERE ApplicationId = ? ORDER BY Rights, Name', [applicationId]);
    return rows;
  }

  // Sets a role's rights from the rights the application's manifest declares.
  async function updateRole(roleId, { rights, status }) {
    const [rows] = await db.query(
      'SELECT r.*, a.FolderIdentifier FROM platform_Roles r JOIN platform_Applications a ON a.Id = r.ApplicationId WHERE r.Id = ?',
      [roleId],
    );
    const role = rows[0];
    if (!role) throw notFound('Role not found.', 'RoleNotFound');
    if (rights !== undefined) {
      const manifest = readManifest(role.FolderIdentifier);
      const allowed = (manifest?.rights || []).reduce((mask, right) => mask | Number(right.value), 0b11);
      if ((rights & ~allowed) !== 0) throw badRequest('Rights include bits the application does not declare.', 'InvalidRights');
    }
    await db.query('UPDATE platform_Roles SET Rights = COALESCE(?, Rights), Status = COALESCE(?, Status) WHERE Id = ?', [
      rights ?? null,
      status ?? null,
      roleId,
    ]);
    const [updated] = await db.query('SELECT * FROM platform_Roles WHERE Id = ?', [roleId]);
    return updated[0];
  }

  return { list, get, register, update, listRoles, updateRole };
}
