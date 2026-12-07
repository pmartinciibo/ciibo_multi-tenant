import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import { readManifest } from '../apps/registry.js';
import { badRequest, forbidden, notFound, unauthorized } from '../errors.js';
import { isValidSlug } from '../routing/hosts.js';
import { parseOrThrow, validate } from '../validation.js';
import { createUserSchema, tenantUserOperations, updateUserSchema } from '../users/routes.js';
import { INVITE_CHANNELS, sendInvitation } from '../users/invitations.js';
import { Rights } from '../rights.js';

const hostname = z.string().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a host name such as crewline.ciibo.com.');
const slug = z.string().toLowerCase().refine(isValidSlug, 'Use lowercase letters, numbers and hyphens.');
const stateCode = z.string().toUpperCase().regex(/^[A-Z]{2}$/, 'Use a two-letter US state code.');

const applicationSchema = z.object({
  Name: z.string().min(1).max(100),
  Slug: slug,
  DefaultUrl: hostname,
  SecondaryUrl: hostname.nullable().optional(),
  Status: z.enum(['Enabled', 'Disabled']).optional(),
  FolderIdentifier: slug.refine((value) => value !== 'platform', 'The name platform is reserved.'),
});
const applicationUpdateSchema = applicationSchema.omit({ Slug: true, FolderIdentifier: true }).partial();

const tenantFields = {
  Name: z.string().trim().min(1).max(150),
  StateCode: stateCode,
  Status: z.enum(['Enabled', 'Disabled', 'Suspended']).optional(),
  PaymentTier: z.enum(['Free', 'Paid']).optional(),
  MonthlyPaymentCharge: z.number().min(0).max(99999999).optional(),
  CurrencyCode: z.string().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
};
const tenantSchema = z.object({
  ApplicationId: z.number().int().positive(),
  Slug: slug,
  ...tenantFields,
  Owner: z.object({ email: z.string().max(255).optional().nullable(), phone: z.string().max(30).optional().nullable() }),
  Invite: z.enum(INVITE_CHANNELS),
});
const tenantUpdateSchema = z.object(tenantFields).partial();
const settingScope = {
  applicationId: z.coerce.number().int().positive().nullable().optional(),
  tenantId: z.coerce.number().int().positive().nullable().optional(),
  userId: z.coerce.number().int().positive().nullable().optional(),
};
const settingSchema = z.object({
  ...settingScope,
  name: z.string().trim().min(1).max(100).regex(/^[A-Za-z][A-Za-z0-9_.-]*$/, 'Start with a letter; use letters, numbers, dot, dash or underscore.'),
  value: z.string().max(65000),
});
const rootUserSchema = z.object({ email: z.string().max(255).optional().nullable(), phone: z.string().max(30).optional().nullable() });
const rootUserUpdateSchema = rootUserSchema.extend({ status: z.enum(['Active', 'Disabled']).optional() });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

// The admin section: root host, root users only.
export function adminRouter({ config, services, registry }) {
  const router = express.Router();
  const userOps = tenantUserOperations({ config, services });

  router.use((req, res, next) => {
    if (req.ctx.scope !== 'Root') throw notFound();
    if (!req.user) throw unauthorized();
    if (!req.user.isRoot) throw forbidden();
    next();
  });

  const audit = (req, action, entityName, entityId, extra = {}) =>
    services.audit.record({ userId: req.user.id, action, entityName, entityId, ...extra });

  async function loadTenant(id) {
    const tenant = await services.tenants.get(Number(id));
    if (!tenant) throw notFound('Tenant not found.', 'TenantNotFound');
    const application = await services.applications.get(tenant.ApplicationId);
    return { tenant, application };
  }

  // A settings level: platform (no ids), application, tenant of that application, or user of that tenant.
  async function settingLevel(input) {
    const level = { applicationId: input.applicationId || null, tenantId: input.tenantId || null, userId: input.userId || null };
    if (level.userId && !level.tenantId) throw badRequest('A user setting needs its tenant.', 'InvalidSettingLevel');
    if (level.tenantId && !level.applicationId) throw badRequest('A tenant setting needs its application.', 'InvalidSettingLevel');
    if (level.applicationId && !(await services.applications.get(level.applicationId))) throw notFound('Application not found.', 'ApplicationNotFound');
    if (level.tenantId) {
      const tenant = await services.tenants.get(level.tenantId);
      if (!tenant || tenant.ApplicationId !== level.applicationId) throw notFound('Tenant not found.', 'TenantNotFound');
    }
    if (level.userId) {
      const user = await services.users.getById(level.userId);
      if (!user || user.TenantId !== level.tenantId) throw notFound('User not found.', 'UserNotFound');
    }
    return level;
  }

  // The audit entity for a setting: its name, prefixed with the user for user-level settings.
  const settingEntity = (level, name) => (level.userId ? `user:${level.userId}:${name}` : name).slice(0, 50);

  // Settings
  // Lists are paged, sorted and searched on the server: page, pageSize, sort, sortDir, search.
  router.get('/settings', async (req, res) => {
    const level = await settingLevel(parseOrThrow(z.object(settingScope).passthrough(), req.query));
    res.json(await services.settings.list(level, req.query));
  });

  router.put('/settings', validate(settingSchema), async (req, res) => {
    const level = await settingLevel(req.valid.body);
    await services.settings.set(level, req.valid.body.name, req.valid.body.value);
    await audit(req, 'Update', 'Setting', settingEntity(level, req.valid.body.name), { applicationId: level.applicationId, tenantId: level.tenantId });
    res.json(await services.settings.list(level));
  });

  router.delete('/settings', validate(settingSchema.omit({ value: true })), async (req, res) => {
    const level = await settingLevel(req.valid.body);
    if (!(await services.settings.remove(level, req.valid.body.name))) throw notFound('Setting not found.', 'SettingNotFound');
    await audit(req, 'Delete', 'Setting', settingEntity(level, req.valid.body.name), { applicationId: level.applicationId, tenantId: level.tenantId });
    res.json(await services.settings.list(level));
  });

  // Applications
  router.get('/applications', async (req, res) => res.json(await services.applications.list(req.query)));

  router.get('/applications/options', async (req, res) => res.json({ items: await services.applications.options() }));

  router.get('/applications/:id', async (req, res) => {
    const application = await services.applications.get(Number(req.params.id));
    if (!application) throw notFound('Application not found.', 'ApplicationNotFound');
    res.json(application);
  });

  router.post('/applications', validate(applicationSchema), async (req, res) => {
    const application = await services.applications.register(req.valid.body);
    await registry.refresh();
    await audit(req, 'Create', 'Application', application.Id, { applicationId: application.Id });
    res.status(201).json(application);
  });

  router.put('/applications/:id', validate(applicationUpdateSchema), async (req, res) => {
    const application = await services.applications.update(Number(req.params.id), req.valid.body);
    await registry.refresh();
    await audit(req, 'Update', 'Application', application.Id, { applicationId: application.Id });
    res.json(application);
  });

  router.get('/applications/:id/roles', async (req, res) => {
    const application = await services.applications.get(Number(req.params.id));
    if (!application) throw notFound('Application not found.', 'ApplicationNotFound');
    const manifest = readManifest(application.FolderIdentifier);
    const rights = [
      { name: 'Owner', value: Rights.Owner },
      { name: 'ManageUsers', value: Rights.ManageUsers },
      ...(manifest?.rights || []),
    ];
    res.json({ items: await services.applications.listRoles(application.Id), rights });
  });

  router.put('/roles/:id', validate(z.object({ Rights: z.number().int().min(0).optional(), Status: z.enum(['Enabled', 'Disabled']).optional() })), async (req, res) => {
    const role = await services.applications.updateRole(Number(req.params.id), { rights: req.valid.body.Rights, status: req.valid.body.Status });
    await audit(req, 'Update', 'Role', role.Id, { applicationId: role.ApplicationId });
    res.json(role);
  });

  // Tenants
  router.get('/tenants', async (req, res) => res.json(await services.tenants.list(req.query)));

  // Creating a tenant also creates its first Owner, flagged as platform-managed, and invites them.
  router.post('/tenants', validate(tenantSchema), async (req, res) => {
    const body = req.valid.body;
    const application = await services.applications.get(body.ApplicationId);
    if (!application) throw badRequest('Unknown application.', 'ApplicationNotFound');
    const module = await registry.appModule(application);
    const roles = await services.applications.listRoles(application.Id);
    const ownerRole = roles.find((role) => role.Name === 'Owner');
    if (!ownerRole) throw badRequest('The application has no Owner role.', 'OwnerRoleMissing');

    const { tenant, extra: owner } = await services.tenants.create({
      application,
      topLevelPaths: module.topLevelPaths(),
      values: body,
      afterCreate: (connection, created) =>
        services.users.createTenantUser({
          connection,
          application,
          tenant: created,
          email: body.Owner.email || null,
          phone: body.Owner.phone || null,
          roleIds: [ownerRole.Id],
          invite: body.Invite,
          isPlatformManaged: true,
        }),
    });
    await sendInvitation({ config, services, application, tenant, invite: body.Invite, requestHost: req.ctx.requestHost, ...owner });
    await audit(req, 'Create', 'Tenant', tenant.Id, { applicationId: application.Id, tenantId: tenant.Id });
    res.status(201).json({ tenant, ownerUserId: owner.userId });
  });

  router.get('/tenants/:id', async (req, res) => {
    const { tenant } = await loadTenant(req.params.id);
    const logoUrl = tenant.LogoKey ? await services.storage.platform.presign(tenant.LogoKey).catch(() => null) : null;
    res.json({ ...tenant, logoUrl });
  });

  router.put('/tenants/:id', validate(tenantUpdateSchema), async (req, res) => {
    const tenant = await services.tenants.update(Number(req.params.id), req.valid.body);
    await audit(req, 'Update', 'Tenant', tenant.Id, { applicationId: tenant.ApplicationId, tenantId: tenant.Id });
    res.json(tenant);
  });

  // Logos are 400x400 PNGs with a transparent background, stored under platform/logos/.
  router.post('/tenants/:id/logo', upload.single('logo'), async (req, res) => {
    const { tenant } = await loadTenant(req.params.id);
    if (!req.file) throw badRequest('Choose an image file.', 'FileRequired');
    let png;
    try {
      png = await sharp(req.file.buffer)
        .rotate()
        .resize(400, 400, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
    } catch {
      throw badRequest('That file is not an image we can read.', 'InvalidImage');
    }
    const key = `platform/logos/${tenant.Id}.png`;
    await services.storage.platform.put(key, png, 'image/png');
    await services.tenants.setLogoKey(tenant.Id, key);
    await audit(req, 'Update', 'TenantLogo', tenant.Id, { applicationId: tenant.ApplicationId, tenantId: tenant.Id });
    res.json({ logoKey: key, logoUrl: await services.storage.platform.presign(key) });
  });

  // Users in any tenant
  router.get('/tenants/:id/users', async (req, res) => {
    const { tenant } = await loadTenant(req.params.id);
    res.json(await services.users.listTenantUsers(tenant.Id, req.query));
  });

  router.post('/tenants/:id/users', validate(createUserSchema), async (req, res) => {
    const { tenant, application } = await loadTenant(req.params.id);
    const user = await userOps.create({ actor: req.user, application, tenant, body: req.valid.body, requestHost: req.ctx.requestHost });
    res.status(201).json(user);
  });

  router.get('/tenants/:id/users/:userId', async (req, res) => {
    const { tenant } = await loadTenant(req.params.id);
    res.json(await userOps.get({ tenant, userId: Number(req.params.userId) }));
  });

  router.put('/tenants/:id/users/:userId', validate(updateUserSchema), async (req, res) => {
    const { tenant, application } = await loadTenant(req.params.id);
    res.json(await userOps.update({ actor: req.user, application, tenant, userId: Number(req.params.userId), body: req.valid.body }));
  });

  router.post('/tenants/:id/users/:userId/invite', validate(z.object({ invite: z.enum(['Email', 'Text']) })), async (req, res) => {
    const { tenant, application } = await loadTenant(req.params.id);
    await userOps.resendInvitation({ actor: req.user, application, tenant, userId: Number(req.params.userId), invite: req.valid.body.invite, requestHost: req.ctx.requestHost });
    res.json({ invited: true });
  });

  // Root users
  router.get('/root-users', async (req, res) => res.json(await services.users.listRootUsers(req.query)));

  router.post('/root-users', validate(rootUserSchema), async (req, res) => {
    const user = await services.users.createRootUser(req.valid.body);
    await audit(req, 'Create', 'RootUser', user.Id);
    res.status(201).json(user);
  });

  router.put('/root-users/:id', validate(rootUserUpdateSchema), async (req, res) => {
    const id = Number(req.params.id);
    const { status, email, phone } = req.valid.body;
    if (status && id === req.user.id) throw badRequest('You cannot change your own status.', 'SelfChange');
    await services.users.updateRootUser({ userId: id, status, email, phone });
    await audit(req, 'Update', 'RootUser', id);
    res.json(await services.users.getById(id));
  });

  router.delete('/root-users/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.id) throw badRequest('You cannot remove yourself.', 'SelfChange');
    await services.users.deleteRootUser(id);
    await audit(req, 'Delete', 'RootUser', id);
    res.status(204).end();
  });

  return router;
}
