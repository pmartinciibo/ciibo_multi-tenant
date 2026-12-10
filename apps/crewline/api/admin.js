import { z } from 'zod';
import { CrewlineRights as R } from '../rights.js';
import { editBounds, nextAction, withinBounds } from '../lib/rules.js';
import { addDays, localDateOf } from '../lib/time.js';
import { assertDateOpen, audit, fail, id, isDateLocked, parse, requireAny, tenantSettings, withTransaction } from './common.js';
import { endSchema, startSchema } from './foreman.js';
import { neighbours, recordEntry } from './entries.js';
import { laborCostBetween, rangeSchema } from './reports.js';

// The longest window the All entries page loads at once: its widest choice is the last 6 months (at most 184 days).
const ENTRIES_MAX_DAYS = 186;

const manualSchema = z.discriminatedUnion('type', [
  startSchema.extend({ foremanMemberId: z.number().int().positive(), when: z.string().datetime() }),
  endSchema.extend({ foremanMemberId: z.number().int().positive(), when: z.string().datetime() }),
]);

const editSchema = z.object({
  activityWhen: z.string().datetime().optional(),
  projectId: z.number().int().positive().optional(),
  notes: z.string().max(20000).nullable().optional(),
  members: z.array(z.object({ memberId: z.number().int().positive(), timeIn: z.string().datetime().optional(), timeOut: z.string().datetime().nullable().optional() })).optional(),
});

async function loadActivity(conn, tenantId, activityId, lock = false) {
  const [rows] = await conn.query(`SELECT * FROM crewline_Activities WHERE Id = ? AND TenantId = ?${lock ? ' FOR UPDATE' : ''}`, [activityId, tenantId]);
  if (!rows[0]) throw fail.notFound('Entry not found.', 'EntryNotFound');
  return rows[0];
}

async function activitySnapshot(conn, activity) {
  const [members] = await conn.query('SELECT MemberId, TimeIn, TimeOut FROM crewline_ActivityMembers WHERE ActivityId = ? ORDER BY MemberId', [activity.Id]);
  return { ...activity, Members: members };
}

// Corrections by users with ManageUsers: missed entries, edits inside bounds, deletes. All audited.
export function registerAdminRoutes(router, { services }) {
  const { db, clock } = services;
  const guard = requireAny(services, R.ManageUsers);

  router.get('/admin/foremen', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const settings = await tenantSettings(services, tenant);
    const today = localDateOf(clock.now(), settings.timeZone);
    const [foremen] = await db.query(
      'SELECT Id, FirstName, LastName, UserId FROM crewline_Members WHERE TenantId = ? AND UserId IS NOT NULL AND Status = 1 ORDER BY LastName, FirstName',
      [tenant.Id],
    );
    const items = [];
    for (const foreman of foremen) {
      const [latest] = await db.query('SELECT * FROM crewline_Activities WHERE ForemanMemberId = ? ORDER BY ActivityWhen DESC, Id DESC LIMIT 1', [foreman.Id]);
      items.push({ ...foreman, nextAllowedType: nextAction(latest[0] || null, today), latestEntry: latest[0] || null });
    }
    res.json({ items });
  });

  router.get('/admin/activity-context', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const foremanMemberId = id(req.query.foremanMemberId);
    const [projects] = await db.query("SELECT Id, Name FROM crewline_Projects WHERE TenantId = ? AND Status <> 'Completed' ORDER BY Name", [tenant.Id]);
    const [crew] = await db.query('SELECT Id, FirstName, LastName FROM crewline_Members WHERE TenantId = ? AND Status = 1 ORDER BY LastName', [tenant.Id]);
    const [open] = await db.query(
      `SELECT a.* FROM crewline_Activities a WHERE a.ForemanMemberId = ? AND a.TenantId = ? AND a.ActivityType = 'StartOfDay'
       AND NOT EXISTS (SELECT 1 FROM crewline_Activities e WHERE e.StartActivityId = a.Id) ORDER BY a.ActivityWhen DESC LIMIT 1`,
      [foremanMemberId, tenant.Id],
    );
    let openStart = null;
    if (open[0]) {
      const [rows] = await db.query('SELECT MemberId, TimeIn FROM crewline_ActivityMembers WHERE ActivityId = ?', [open[0].Id]);
      openStart = { ...open[0], Members: rows };
    }
    res.json({ projects, crew, openStart });
  });

  // Paged, sorted and searched on the server: page, pageSize, sort, sortDir, search, from, to, type, site.
  router.get('/admin/activities', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '1970-01-01';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : '9999-12-31';
    const type = ['StartOfDay', 'EndOfDay'].includes(req.query.type) ? req.query.type : null;
    const site = req.query.site === 'Outside' ? 1 : req.query.site === 'Inside' ? 0 : null;
    res.json(await services.pagedList(req.query, {
      select: `a.Id, a.ActivityType, a.ActivityWhen, a.LocalDate, a.StartActivityId, a.OutsideSite, a.Notes, a.ForemanMemberId, a.ProjectId,
        p.Name AS ProjectName, CONCAT(m.FirstName, ' ', m.LastName) AS ForemanName, a.PhotoKey IS NOT NULL AS HasPhoto`,
      from: 'crewline_Activities a JOIN crewline_Projects p ON p.Id = a.ProjectId JOIN crewline_Members m ON m.Id = a.ForemanMemberId',
      where: 'a.TenantId = ? AND a.LocalDate BETWEEN ? AND ? AND (? IS NULL OR a.ActivityType = ?) AND (? IS NULL OR a.OutsideSite = ?)',
      params: [tenant.Id, from, to, type, type, site, site],
      sorts: {
        when: 'a.ActivityWhen',
        type: 'a.ActivityType',
        foreman: "CONCAT(m.LastName, ' ', m.FirstName)",
        project: 'p.Name',
        site: 'a.OutsideSite',
        notes: 'a.Notes',
      },
      defaultSort: { key: 'when', dir: 'desc' },
      search: ["CONCAT(m.FirstName, ' ', m.LastName)", 'p.Name', 'a.Notes'],
      idColumn: 'a.Id',
    }));
  });

  // Every entry in a window of up to ENTRIES_MAX_DAYS, with crew, location and elapsed time, for the All entries page.
  // Query: from, to (YYYY-MM-DD), optional foremanMemberId. Cost per start (and weekly pay) only with ViewCosts.
  router.get('/admin/entries', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const { from, to } = parse(rangeSchema, { from: req.query.from, to: req.query.to });
    if (addDays(from, ENTRIES_MAX_DAYS - 1) < to) throw fail.badRequest(`Choose a range of ${ENTRIES_MAX_DAYS} days or less.`, 'RangeTooLong');
    const foremanMemberId = req.query.foremanMemberId ? id(req.query.foremanMemberId) : null;
    const settings = await tenantSettings(services, tenant);

    const [entries] = await db.query(
      `SELECT a.Id, a.ActivityType, a.ActivityWhen, a.LocalDate, a.StartActivityId, a.ForemanMemberId, a.ProjectId,
         a.Latitude, a.Longitude, a.LocationAccuracy, a.OutsideSite, a.Notes,
         a.PhotoKey IS NOT NULL AS HasPhoto, a.ThumbnailKey IS NOT NULL AS HasThumbnail,
         p.Name AS ProjectName, CONCAT(m.FirstName, ' ', m.LastName) AS ForemanName, s.ActivityWhen AS StartWhen,
         (SELECT e.Id FROM crewline_Activities e WHERE e.StartActivityId = a.Id) AS EndActivityId
       FROM crewline_Activities a
       JOIN crewline_Projects p ON p.Id = a.ProjectId
       JOIN crewline_Members m ON m.Id = a.ForemanMemberId
       LEFT JOIN crewline_Activities s ON s.Id = a.StartActivityId
       WHERE a.TenantId = ? AND a.LocalDate BETWEEN ? AND ? AND (? IS NULL OR a.ForemanMemberId = ?)
       ORDER BY a.ActivityWhen DESC, a.Id DESC`,
      [tenant.Id, from, to, foremanMemberId, foremanMemberId],
    );
    const crewByActivity = new Map();
    if (entries.length) {
      const [crew] = await db.query(
        `SELECT am.ActivityId, am.MemberId, CONCAT(m.FirstName, ' ', m.LastName) AS Name FROM crewline_ActivityMembers am
         JOIN crewline_Members m ON m.Id = am.MemberId WHERE am.ActivityId IN (?) ORDER BY m.LastName, m.FirstName`,
        [entries.map((e) => e.Id)],
      );
      for (const row of crew) {
        if (!crewByActivity.has(row.ActivityId)) crewByActivity.set(row.ActivityId, []);
        crewByActivity.get(row.ActivityId).push({ memberId: row.MemberId, name: row.Name });
      }
    }

    // Foremen: crew members who can sign in, plus anyone who has led a crew.
    const [foremen] = await db.query(
      `SELECT m.Id, CONCAT(m.FirstName, ' ', m.LastName) AS Name FROM crewline_Members m
       WHERE m.TenantId = ? AND (m.UserId IS NOT NULL OR EXISTS (SELECT 1 FROM crewline_Activities a WHERE a.ForemanMemberId = m.Id))
       ORDER BY m.LastName, m.FirstName`,
      [tenant.Id],
    );
    const result = {
      from,
      to,
      timeZone: settings.timeZone,
      foremen,
      entries: entries.map((e) => ({ ...e, HasPhoto: Boolean(e.HasPhoto), HasThumbnail: Boolean(e.HasThumbnail), Crew: crewByActivity.get(e.Id) || [] })),
    };

    if (services.hasRight(req.user, R.ViewCosts)) {
      const cost = await laborCostBetween(services, tenant, settings, from, to);
      const startCost = {};
      const weeklyPay = [];
      for (const [key, amount] of Object.entries(cost.groups)) {
        const [kind, first, second] = key.split(':');
        if (kind === 'activity') startCost[first] = amount;
        else if (kind === 'week') weeklyPay.push({ memberId: Number(first), weekStart: second, amount });
      }
      result.costs = { startCost, weeklyPay, crewWithoutRate: cost.crewWithoutRate.length };
    }
    res.json(result);
  });

  // Adds a missed entry at a chosen time, for example the EndOfDay that clears a foreman's CallOwner.
  router.post('/admin/activities', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const input = parse(manualSchema, req.body);
    const when = new Date(input.when);
    if (when > clock.now()) throw fail.badRequest('A missed entry cannot be in the future.', 'FutureEntry');
    const settings = await tenantSettings(services, tenant);
    const result = await withTransaction(db, async (conn) => {
      const [foremen] = await conn.query('SELECT * FROM crewline_Members WHERE Id = ? AND TenantId = ?', [input.foremanMemberId, tenant.Id]);
      if (!foremen[0]) throw fail.badRequest('Unknown foreman.', 'InvalidForeman');
      const created = await recordEntry(conn, { services, tenant, settings, foreman: foremen[0], input, when, manual: true, createdByUserId: req.user.id });
      const after = await activitySnapshot(conn, await loadActivity(conn, tenant.Id, created.id));
      await audit(conn, { tenantId: tenant.Id, userId: req.user.id, action: 'Create', entityName: 'Activity', entityId: created.id, after });
      return created;
    });
    res.status(201).json(result);
  });

  router.get('/admin/activities/:id/edit-context', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const activity = await loadActivity(db, tenant.Id, id(req.params.id));
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const near = await neighbours(conn, activity.ForemanMemberId, activity.ActivityWhen, activity.Id);
      await conn.commit();
      const [members] = await db.query(
        `SELECT am.*, m.FirstName, m.LastName FROM crewline_ActivityMembers am JOIN crewline_Members m ON m.Id = am.MemberId WHERE am.ActivityId = ?`,
        [activity.Id],
      );
      // Members also on the paired end crew cannot be dropped from the start.
      let lockedMemberIds = [];
      if (activity.ActivityType === 'StartOfDay') {
        const [ends] = await db.query('SELECT am.MemberId FROM crewline_Activities e JOIN crewline_ActivityMembers am ON am.ActivityId = e.Id WHERE e.StartActivityId = ?', [activity.Id]);
        lockedMemberIds = ends.map((row) => row.MemberId);
      }
      res.json({ activity, members, bounds: editBounds(near), locked: await isDateLocked(db, tenant.Id, activity.LocalDate), lockedMemberIds });
    } finally {
      conn.release();
    }
  });

  // Edits an entry inside its bounds: between the foreman's neighbouring entries, on an open date.
  router.put('/admin/activities/:id', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const input = parse(editSchema, req.body);
    const settings = await tenantSettings(services, tenant);
    const updated = await withTransaction(db, async (conn) => {
      const activity = await loadActivity(conn, tenant.Id, id(req.params.id), true);
      const before = await activitySnapshot(conn, activity);
      await assertDateOpen(conn, tenant.Id, activity.LocalDate);

      if (input.activityWhen) {
        const when = new Date(input.activityWhen);
        const near = await neighbours(conn, activity.ForemanMemberId, activity.ActivityWhen, activity.Id);
        if (!withinBounds(when, editBounds(near))) throw fail.badRequest("The new time must stay between the foreman's neighbouring entries.", 'OutOfBounds');
        const localDate = localDateOf(when, settings.timeZone);
        await assertDateOpen(conn, tenant.Id, localDate);
        const pairedDate = activity.ActivityType === 'EndOfDay'
          ? (await loadActivity(conn, tenant.Id, activity.StartActivityId)).LocalDate
          : (await conn.query('SELECT LocalDate FROM crewline_Activities WHERE StartActivityId = ?', [activity.Id]))[0][0]?.LocalDate;
        if (pairedDate && pairedDate !== localDate) throw fail.badRequest('A start and its end must stay on the same date.', 'CrossesMidnight');
        await conn.query('UPDATE crewline_Activities SET ActivityWhen = ?, LocalDate = ? WHERE Id = ?', [when, localDate, activity.Id]);
      }
      if (input.projectId) {
        const [projects] = await conn.query('SELECT Id FROM crewline_Projects WHERE Id = ? AND TenantId = ?', [input.projectId, tenant.Id]);
        if (!projects[0]) throw fail.badRequest('Unknown project.', 'InvalidProject');
        await conn.query('UPDATE crewline_Activities SET ProjectId = ? WHERE Id = ? OR StartActivityId = ?', [input.projectId, activity.Id, activity.Id]);
      }
      if (input.notes !== undefined) await conn.query('UPDATE crewline_Activities SET Notes = ? WHERE Id = ?', [input.notes, activity.Id]);
      // Member times are kept on the start's rows, which drive cost.
      for (const member of input.members || []) {
        const startId = activity.ActivityType === 'StartOfDay' ? activity.Id : activity.StartActivityId;
        const [rows] = await conn.query('SELECT * FROM crewline_ActivityMembers WHERE ActivityId = ? AND MemberId = ?', [startId, member.memberId]);
        const row = rows[0];
        if (!row) throw fail.badRequest(`Member ${member.memberId} is not on this crew.`, 'InvalidMember');
        const timeIn = member.timeIn ? new Date(member.timeIn) : new Date(row.TimeIn);
        const timeOut = member.timeOut === undefined ? row.TimeOut : member.timeOut && new Date(member.timeOut);
        if (timeOut && timeOut < timeIn) throw fail.badRequest('Time out must not be before time in.', 'InvalidTimes');
        if (localDateOf(timeIn, settings.timeZone) !== activity.LocalDate || (timeOut && localDateOf(timeOut, settings.timeZone) !== activity.LocalDate)) {
          throw fail.badRequest('Shifts never cross midnight.', 'CrossesMidnight');
        }
        await conn.query('UPDATE crewline_ActivityMembers SET TimeIn = ?, TimeOut = ? WHERE ActivityId = ? AND MemberId = ?', [timeIn, timeOut || null, startId, member.memberId]);
        await conn.query('UPDATE crewline_ActivityMembers am JOIN crewline_Activities e ON e.Id = am.ActivityId SET am.TimeIn = ?, am.TimeOut = ? WHERE e.StartActivityId = ? AND am.MemberId = ?', [timeIn, timeOut || null, startId, member.memberId]);
      }
      const after = await activitySnapshot(conn, await loadActivity(conn, tenant.Id, activity.Id));
      await audit(conn, { tenantId: tenant.Id, userId: req.user.id, action: 'Update', entityName: 'Activity', entityId: activity.Id, before, after });
      return after;
    });
    res.json(updated);
  });

  // Deletes an entry. Deleting a start also deletes its paired end; deleting an end reopens the start.
  router.delete('/admin/activities/:id', guard, async (req, res) => {
    const tenant = req.appCtx.tenant;
    const keys = await withTransaction(db, async (conn) => {
      const activity = await loadActivity(conn, tenant.Id, id(req.params.id), true);
      await assertDateOpen(conn, tenant.Id, activity.LocalDate);
      const before = await activitySnapshot(conn, activity);
      const [paired] = await conn.query('SELECT PhotoKey, ThumbnailKey FROM crewline_Activities WHERE StartActivityId = ?', [activity.Id]);
      if (activity.ActivityType === 'EndOfDay') {
        await conn.query('UPDATE crewline_ActivityMembers SET TimeOut = NULL WHERE ActivityId = ?', [activity.StartActivityId]);
      }
      await conn.query('DELETE FROM crewline_Activities WHERE Id = ?', [activity.Id]);
      await audit(conn, { tenantId: tenant.Id, userId: req.user.id, action: 'Delete', entityName: 'Activity', entityId: activity.Id, before });
      return [activity, ...paired].flatMap((row) => [row.PhotoKey, row.ThumbnailKey]).filter(Boolean);
    });
    await Promise.allSettled(keys.map((key) => services.storage.delete(key)));
    res.status(204).end();
  });
}
