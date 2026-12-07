import { z } from 'zod';
import { CrewlineRights as R } from '../rights.js';
import { addDays, isMonday } from '../lib/time.js';
import { audit, fail, id, parse, requireAny } from './common.js';

const money = z.number().min(0).max(9_999_999_999);
const projectSchema = z.object({
  Name: z.string().trim().min(1).max(150),
  Status: z.enum(['Pending', 'InProgress', 'Completed']).default('Pending'),
  TotalAmount: money.default(0),
  AmountPaid: money.default(0),
  SiteLatitude: z.number().min(-90).max(90).nullable().default(null),
  SiteLongitude: z.number().min(-180).max(180).nullable().default(null),
  SiteRadiusMeters: z.number().int().min(10).max(100_000).nullable().default(null),
});

const memberSchema = z.object({
  FirstName: z.string().trim().min(1).max(100),
  LastName: z.string().trim().min(1).max(100),
  PhoneNumber: z.string().trim().max(20).nullable().default(null),
  Classification: z.string().trim().max(100).nullable().default(null),
  PayType: z.enum(['Hourly', 'Daily', 'Weekly']).default('Hourly'),
  Rate: z.number().min(0).max(99_999_999).nullable().default(null),
  Street: z.string().trim().max(200).nullable().default(null),
  City: z.string().trim().max(100).nullable().default(null),
  State: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).nullable().default(null),
  Zip: z.string().trim().max(10).nullable().default(null),
  Status: z.union([z.literal(0), z.literal(1)]).default(1),
  UserId: z.number().int().positive().nullable().default(null),
});

const PROJECT_COLUMNS = Object.keys(projectSchema.shape);
const MEMBER_COLUMNS = Object.keys(memberSchema.shape);

function duplicate(error, message) {
  if (error?.code === 'ER_DUP_ENTRY') throw fail.conflict(message, 'Duplicate');
  throw error;
}

// Projects, crew members, pay periods and adjustments.
export function registerManageRoutes(router, { services }) {
  const { db, clock } = services;
  const canProjects = requireAny(services, R.ManageProjects);
  const canMembers = requireAny(services, R.ManageUsers);

  const tenantOf = (req) => req.appCtx.tenant;
  const record = (req, action, entityName, entityId, before, after) =>
    audit(db, { tenantId: tenantOf(req).Id, userId: req.user.id, action, entityName, entityId, before, after });

  // Lists are paged, sorted and searched on the server: page, pageSize, sort, sortDir, search, plus filters.
  const oneOf = (value, allowed) => (allowed.includes(value) ? value : null);

  // Projects
  router.get('/projects', canProjects, async (req, res) => {
    const status = oneOf(req.query.status, ['Pending', 'InProgress', 'Completed']);
    res.json(await services.pagedList(req.query, {
      select: 'p.*',
      from: 'crewline_Projects p',
      where: 'p.TenantId = ? AND (? IS NULL OR p.Status = ?)',
      params: [tenantOf(req).Id, status, status],
      sorts: { name: 'p.Name', status: 'p.Status', total: 'p.TotalAmount', paid: 'p.AmountPaid', site: 'p.SiteLatitude', createdAt: 'p.CreatedAt' },
      defaultSort: { key: 'name', dir: 'asc' },
      search: ['p.Name'],
      idColumn: 'p.Id',
    }));
  });

  router.post('/projects', canProjects, async (req, res) => {
    const values = parse(projectSchema, req.body);
    const [result] = await db
      .query(`INSERT INTO crewline_Projects (TenantId, ${PROJECT_COLUMNS.join(', ')}) VALUES (?${', ?'.repeat(PROJECT_COLUMNS.length)})`, [
        tenantOf(req).Id,
        ...PROJECT_COLUMNS.map((key) => values[key]),
      ])
      .catch((error) => duplicate(error, 'A project with that name already exists.'));
    await record(req, 'Create', 'Project', result.insertId, null, values);
    res.status(201).json({ Id: result.insertId, ...values });
  });

  router.put('/projects/:id', canProjects, async (req, res) => {
    const projectId = id(req.params.id);
    const values = parse(projectSchema.partial(), req.body);
    const [rows] = await db.query('SELECT * FROM crewline_Projects WHERE Id = ? AND TenantId = ?', [projectId, tenantOf(req).Id]);
    if (!rows[0]) throw fail.notFound('Project not found.');
    const keys = PROJECT_COLUMNS.filter((key) => req.body?.[key] !== undefined);
    if (keys.length) {
      await db
        .query(`UPDATE crewline_Projects SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE Id = ?`, [...keys.map((key) => values[key]), projectId])
        .catch((error) => duplicate(error, 'A project with that name already exists.'));
    }
    const [after] = await db.query('SELECT * FROM crewline_Projects WHERE Id = ?', [projectId]);
    await record(req, 'Update', 'Project', projectId, rows[0], after[0]);
    res.json(after[0]);
  });

  router.delete('/projects/:id', canProjects, async (req, res) => {
    const projectId = id(req.params.id);
    const [rows] = await db.query('SELECT * FROM crewline_Projects WHERE Id = ? AND TenantId = ?', [projectId, tenantOf(req).Id]);
    if (!rows[0]) throw fail.notFound('Project not found.');
    const [[{ used }]] = await db.query('SELECT COUNT(*) AS used FROM crewline_Activities WHERE ProjectId = ?', [projectId]);
    if (used) throw fail.conflict('This project has entries. Mark it Completed instead.', 'ProjectInUse');
    await db.query('DELETE FROM crewline_Projects WHERE Id = ?', [projectId]);
    await record(req, 'Delete', 'Project', projectId, rows[0], null);
    res.status(204).end();
  });

  // Crew members. Labor members have no login; foremen link to a tenant user through UserId.
  async function assertTenantUser(req, userId) {
    if (!userId) return;
    const user = await services.users.getById(userId);
    if (!user || user.TenantId !== tenantOf(req).Id) throw fail.badRequest('That login does not belong to this company.', 'InvalidUser');
  }

  const MEMBER_NAME = "CONCAT(m.LastName, ' ', m.FirstName)";

  router.get('/members', canMembers, async (req, res) => {
    const status = req.query.status === 'Enabled' ? 1 : req.query.status === 'Disabled' ? 0 : null;
    const role = oneOf(req.query.role, ['Foreman', 'Labor']);
    res.json(await services.pagedList(req.query, {
      select: 'm.*',
      from: 'crewline_Members m',
      where: `m.TenantId = ? AND (? IS NULL OR m.Status = ?)
        AND (? IS NULL OR (? = 'Foreman' AND m.UserId IS NOT NULL) OR (? = 'Labor' AND m.UserId IS NULL))`,
      params: [tenantOf(req).Id, status, status, role, role, role],
      sorts: {
        name: MEMBER_NAME,
        classification: 'm.Classification',
        payType: 'm.PayType',
        rate: 'm.Rate',
        login: 'm.UserId',
        status: 'm.Status',
      },
      defaultSort: { key: 'name', dir: 'asc' },
      search: ["CONCAT(m.FirstName, ' ', m.LastName)", 'm.PhoneNumber', 'm.Classification'],
      idColumn: 'm.Id',
    }));
  });

  // Every crew member's id and name, for pickers.
  router.get('/members/options', requireAny(services, R.ManageUsers, R.ManageProjects), async (req, res) => {
    const [items] = await db.query('SELECT Id, FirstName, LastName, Status FROM crewline_Members WHERE TenantId = ? ORDER BY LastName, FirstName', [tenantOf(req).Id]);
    res.json({ items });
  });

  router.post('/members', canMembers, async (req, res) => {
    const values = parse(memberSchema, req.body);
    await assertTenantUser(req, values.UserId);
    const [result] = await db
      .query(`INSERT INTO crewline_Members (TenantId, ${MEMBER_COLUMNS.join(', ')}) VALUES (?${', ?'.repeat(MEMBER_COLUMNS.length)})`, [
        tenantOf(req).Id,
        ...MEMBER_COLUMNS.map((key) => values[key]),
      ])
      .catch((error) => duplicate(error, 'That login is already linked to another crew member.'));
    await record(req, 'Create', 'Member', result.insertId, null, values);
    res.status(201).json({ Id: result.insertId, ...values });
  });

  router.put('/members/:id', canMembers, async (req, res) => {
    const memberId = id(req.params.id);
    const values = parse(memberSchema.partial(), req.body);
    const [rows] = await db.query('SELECT * FROM crewline_Members WHERE Id = ? AND TenantId = ?', [memberId, tenantOf(req).Id]);
    if (!rows[0]) throw fail.notFound('Member not found.');
    if (values.UserId) await assertTenantUser(req, values.UserId);
    const keys = MEMBER_COLUMNS.filter((key) => req.body?.[key] !== undefined);
    if (keys.length) {
      await db
        .query(`UPDATE crewline_Members SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE Id = ?`, [...keys.map((key) => values[key]), memberId])
        .catch((error) => duplicate(error, 'That login is already linked to another crew member.'));
    }
    const [after] = await db.query('SELECT * FROM crewline_Members WHERE Id = ?', [memberId]);
    await record(req, 'Update', 'Member', memberId, rows[0], after[0]);
    res.json(after[0]);
  });

  // Tenant logins that can be linked to a foreman member.
  router.get('/members/logins', canMembers, async (req, res) => {
    const [linked] = await db.query('SELECT UserId FROM crewline_Members WHERE TenantId = ? AND UserId IS NOT NULL', [tenantOf(req).Id]);
    res.json({ linkedUserIds: linked.map((row) => row.UserId) });
  });

  // Pay periods: weekly, Monday to Sunday.
  const ADJUSTMENT_TOTAL = '(SELECT COALESCE(SUM(ad.Amount), 0) FROM crewline_Adjustments ad WHERE ad.PayPeriodId = pp.Id)';

  router.get('/pay-periods', requireAny(services, R.ManageProjects, R.ViewCosts), async (req, res) => {
    const status = oneOf(req.query.status, ['Open', 'Locked']);
    res.json(await services.pagedList(req.query, {
      select: `pp.*, ${ADJUSTMENT_TOTAL} AS AdjustmentTotal`,
      from: 'crewline_PayPeriods pp',
      where: 'pp.TenantId = ? AND (? IS NULL OR pp.Status = ?)',
      params: [tenantOf(req).Id, status, status],
      sorts: { start: 'pp.StartDate', end: 'pp.EndDate', status: 'pp.Status', adjustments: ADJUSTMENT_TOTAL, lockedAt: 'pp.LockedAt' },
      defaultSort: { key: 'start', dir: 'desc' },
      search: ["DATE_FORMAT(pp.StartDate, '%Y-%m-%d')", "DATE_FORMAT(pp.EndDate, '%Y-%m-%d')"],
      idColumn: 'pp.Id',
    }));
  });

  // Every locked pay period, for the adjustment picker.
  router.get('/pay-periods/options', requireAny(services, R.ManageProjects, R.ViewCosts), async (req, res) => {
    const [items] = await db.query("SELECT Id, StartDate, EndDate, Status FROM crewline_PayPeriods WHERE TenantId = ? AND Status = 'Locked' ORDER BY StartDate DESC", [tenantOf(req).Id]);
    res.json({ items });
  });

  router.post('/pay-periods', canProjects, async (req, res) => {
    const { startDate } = parse(z.object({ startDate: z.string().refine(isMonday, 'Pay periods start on a Monday.') }), req.body);
    const endDate = addDays(startDate, 6);
    const [result] = await db
      .query('INSERT INTO crewline_PayPeriods (TenantId, StartDate, EndDate) VALUES (?, ?, ?)', [tenantOf(req).Id, startDate, endDate])
      .catch((error) => duplicate(error, 'That pay period already exists.'));
    await record(req, 'Create', 'PayPeriod', result.insertId, null, { startDate, endDate });
    res.status(201).json({ Id: result.insertId, StartDate: startDate, EndDate: endDate, Status: 'Open' });
  });

  // Owner or ManageProjects can lock a period. Entries in a locked period can't be edited.
  router.post('/pay-periods/:id/lock', canProjects, async (req, res) => {
    const periodId = id(req.params.id);
    const [rows] = await db.query('SELECT * FROM crewline_PayPeriods WHERE Id = ? AND TenantId = ?', [periodId, tenantOf(req).Id]);
    if (!rows[0]) throw fail.notFound('Pay period not found.');
    if (rows[0].Status === 'Locked') throw fail.conflict('This pay period is already locked.', 'AlreadyLocked');
    await db.query("UPDATE crewline_PayPeriods SET Status = 'Locked', LockedAt = ?, LockedByUserId = ? WHERE Id = ?", [clock.now(), req.user.id, periodId]);
    await record(req, 'Lock', 'PayPeriod', periodId, rows[0], { Status: 'Locked' });
    res.json({ ...rows[0], Status: 'Locked' });
  });

  // Corrections to a locked period. Amount is the authoritative cost change; Hours is kept for reporting.
  router.get('/adjustments', requireAny(services, R.ManageProjects, R.ViewCosts), async (req, res) => {
    const payPeriodId = Number.parseInt(req.query.payPeriodId, 10) || null;
    res.json(await services.pagedList(req.query, {
      select: "ad.*, CONCAT(m.FirstName, ' ', m.LastName) AS MemberName, pp.StartDate, pp.EndDate",
      from: 'crewline_Adjustments ad JOIN crewline_Members m ON m.Id = ad.MemberId JOIN crewline_PayPeriods pp ON pp.Id = ad.PayPeriodId',
      where: 'ad.TenantId = ? AND (? IS NULL OR ad.PayPeriodId = ?)',
      params: [tenantOf(req).Id, payPeriodId, payPeriodId],
      sorts: { period: 'pp.StartDate', member: MEMBER_NAME, hours: 'ad.Hours', amount: 'ad.Amount', reason: 'ad.Reason', createdAt: 'ad.CreatedAt' },
      defaultSort: { key: 'createdAt', dir: 'desc' },
      search: ["CONCAT(m.FirstName, ' ', m.LastName)", 'ad.Reason'],
      idColumn: 'ad.Id',
    }));
  });

  router.post('/adjustments', canProjects, async (req, res) => {
    const values = parse(
      z.object({
        payPeriodId: z.number().int().positive(),
        memberId: z.number().int().positive(),
        hours: z.number().min(-1000).max(1000).default(0),
        amount: z.number().min(-1_000_000).max(1_000_000),
        reason: z.string().trim().min(1).max(1000),
      }),
      req.body,
    );
    const tenantId = tenantOf(req).Id;
    const [periods] = await db.query('SELECT * FROM crewline_PayPeriods WHERE Id = ? AND TenantId = ?', [values.payPeriodId, tenantId]);
    if (!periods[0]) throw fail.badRequest('Unknown pay period.', 'InvalidPayPeriod');
    if (periods[0].Status !== 'Locked') throw fail.conflict('Adjustments are for locked periods. Edit the entries instead.', 'PeriodOpen');
    const [members] = await db.query('SELECT Id FROM crewline_Members WHERE Id = ? AND TenantId = ?', [values.memberId, tenantId]);
    if (!members[0]) throw fail.badRequest('Unknown crew member.', 'InvalidMember');
    const [result] = await db.query(
      'INSERT INTO crewline_Adjustments (TenantId, PayPeriodId, MemberId, Hours, Amount, Reason, CreatedByUserId) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [tenantId, values.payPeriodId, values.memberId, values.hours, values.amount, values.reason, req.user.id],
    );
    await record(req, 'Create', 'Adjustment', result.insertId, null, values);
    res.status(201).json({ Id: result.insertId, ...values });
  });
}
