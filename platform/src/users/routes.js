import express from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound, unauthorized } from '../errors.js';
import { hasRight, Rights } from '../rights.js';
import { validate } from '../validation.js';
import { INVITE_CHANNELS, sendInvitation } from './invitations.js';

export const createUserSchema = z.object({
  email: z.string().max(255).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  roleIds: z.array(z.number().int().positive()).default([]),
  invite: z.enum(INVITE_CHANNELS),
});

export const updateUserSchema = z.object({
  roleIds: z.array(z.number().int().positive()).optional(),
  status: z.enum(['Active', 'Disabled']).optional(),
  email: z.string().max(255).nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
});

// Shared by the admin section (any tenant) and the tenant's own user page (that tenant only).
export function tenantUserOperations({ config, services }) {
  async function ownerRoleIds(applicationId) {
    const roles = await services.applications.listRoles(applicationId);
    return roles.filter((role) => Number(role.Rights) & Rights.Owner).map((role) => role.Id);
  }

  async function assertCanGrant(actor, applicationId, roleIds) {
    if (actor.isRoot || hasRight(actor, Rights.Owner)) return;
    const owners = await ownerRoleIds(applicationId);
    if (roleIds.some((id) => owners.includes(id))) throw forbidden('Only an Owner can grant the Owner role.', 'OwnerRoleRestricted');
  }

  async function create({ actor, application, tenant, body, requestHost }) {
    await assertCanGrant(actor, application.Id, body.roleIds);
    const created = await services.users.createTenantUser({
      application,
      tenant,
      email: body.email || null,
      phone: body.phone || null,
      roleIds: body.roleIds,
      invite: body.invite,
    });
    await sendInvitation({ config, services, application, tenant, invite: body.invite, requestHost, ...created });
    await services.audit.record({ userId: actor.id, applicationId: application.Id, tenantId: tenant.Id, action: 'Create', entityName: 'User', entityId: created.userId });
    return services.users.getById(created.userId);
  }

  async function update({ actor, application, tenant, userId, body }) {
    const target = await services.users.getById(userId);
    if (!target || target.TenantId !== tenant.Id) throw notFound('User not found.', 'UserNotFound');
    if (!actor.isRoot && target.IsPlatformManaged) throw forbidden('This user is managed by the platform.', 'PlatformManagedUser');
    if (!actor.isRoot && target.Id === actor.id && body.status === 'Disabled') throw badRequest('You cannot disable yourself.', 'SelfDisable');
    if (body.roleIds) await assertCanGrant(actor, application.Id, body.roleIds);
    await services.users.updateTenantUser({ application, tenantId: tenant.Id, userId, roleIds: body.roleIds, status: body.status, email: body.email, phone: body.phone });
    await services.audit.record({ userId: actor.id, applicationId: application.Id, tenantId: tenant.Id, action: 'Update', entityName: 'User', entityId: userId });
    return get({ tenant, userId });
  }

  // One tenant user with their roles.
  async function get({ tenant, userId }) {
    const user = await services.users.getById(userId);
    if (!user || user.TenantId !== tenant.Id) throw notFound('User not found.', 'UserNotFound');
    const roles = await services.users.rolesFor(userId, tenant.Id);
    return { ...user, Roles: roles.map((role) => ({ Id: role.Id, Name: role.Name })) };
  }

  async function resendInvitation({ actor, application, tenant, userId, invite, requestHost }) {
    const target = await services.users.getById(userId);
    if (!target || target.TenantId !== tenant.Id) throw notFound('User not found.', 'UserNotFound');
    if (target.Status === 'Disabled') throw badRequest('This user is disabled.', 'UserDisabled');
    if (invite === 'Email' && !target.EmailAddress) throw badRequest('This user has no email address.', 'EmailRequired');
    if (invite === 'Text' && !target.PhoneNumber) throw badRequest('This user has no phone number.', 'PhoneRequired');
    const token = await services.users.reissueInvitation(userId);
    await sendInvitation({ config, services, application, tenant, invite, token, emailAddress: target.EmailAddress, phoneNumber: target.PhoneNumber, requestHost });
    await services.audit.record({ userId: actor.id, applicationId: application.Id, tenantId: tenant.Id, action: 'Invite', entityName: 'User', entityId: userId });
  }

  return { create, update, get, resendInvitation };
}

// /api/v1/platform/users: a tenant user with ManageUsers manages users of that tenant only.
export function usersRouter({ config, services }) {
  const router = express.Router();
  const operations = tenantUserOperations({ config, services });

  router.use((req, res, next) => {
    if (req.ctx.scope !== 'Tenant') throw notFound();
    if (!req.user) throw unauthorized();
    if (!hasRight(req.user, Rights.ManageUsers)) throw forbidden();
    next();
  });

  // Paged, sorted and searched on the server: page, pageSize, sort, sortDir, search, status.
  router.get('/', async (req, res) => res.json(await services.users.listTenantUsers(req.ctx.tenant.Id, req.query)));

  router.get('/roles', async (req, res) => {
    const roles = await services.applications.listRoles(req.ctx.application.Id);
    res.json({ items: roles.filter((role) => role.Status === 'Enabled') });
  });

  router.post('/', validate(createUserSchema), async (req, res) => {
    const user = await operations.create({
      actor: req.user,
      application: req.ctx.application,
      tenant: req.ctx.tenant,
      body: req.valid.body,
      requestHost: req.ctx.requestHost,
    });
    res.status(201).json(user);
  });

  router.put('/:userId', validate(updateUserSchema), async (req, res) => {
    const user = await operations.update({
      actor: req.user,
      application: req.ctx.application,
      tenant: req.ctx.tenant,
      userId: Number(req.params.userId),
      body: req.valid.body,
    });
    res.json(user);
  });

  router.post('/:userId/invite', validate(z.object({ invite: z.enum(['Email', 'Text']) })), async (req, res) => {
    await operations.resendInvitation({
      actor: req.user,
      application: req.ctx.application,
      tenant: req.ctx.tenant,
      userId: Number(req.params.userId),
      invite: req.valid.body.invite,
      requestHost: req.ctx.requestHost,
    });
    res.json({ invited: true });
  });

  return router;
}
