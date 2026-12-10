import { z } from 'zod';
import { CrewlineRights as R } from '../rights.js';
import { nextAction } from '../lib/rules.js';
import { addDays, localDateOf, weekStart } from '../lib/time.js';
import { currentForeman, fail, id, parse, requireAny, tenantSettings, withTransaction } from './common.js';
import { processPhoto, recordEntry, storePhoto } from './entries.js';
import { laborCostBetween } from './reports.js';

const location = {
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().min(0).nullable().optional(),
  notes: z.string().max(20000).nullable().optional(),
};

export const startSchema = z.object({ type: z.literal('StartOfDay'), projectId: z.number().int().positive(), memberIds: z.array(z.number().int().positive()).default([]), ...location });
export const endSchema = z.object({
  type: z.literal('EndOfDay'),
  members: z.array(z.object({ memberId: z.number().int().positive(), timeOut: z.string().datetime().nullable().optional() })).default([]),
  ...location,
});
export const entrySchema = z.discriminatedUnion('type', [startSchema, endSchema]);

async function latestEntry(db, foremanMemberId) {
  const [rows] = await db.query(
    'SELECT * FROM crewline_Activities WHERE ForemanMemberId = ? ORDER BY ActivityWhen DESC, Id DESC LIMIT 1',
    [foremanMemberId],
  );
  return rows[0] || null;
}

// Foreman entries, the dashboard and photo reads.
export function registerForemanRoutes(router, { services, upload }) {
  const { db, clock } = services;

  router.get('/dashboard', requireAny(services, R.Foreman, R.ManageUsers, R.ViewCosts, R.ManageProjects), async (req, res) => {
    const tenant = req.appCtx.tenant;
    const settings = await tenantSettings(services, tenant);
    const today = localDateOf(clock.now(), settings.timeZone);
    const result = { today, timeZone: settings.timeZone };

    const foreman = await currentForeman(services, req);
    if (foreman) {
      const latest = await latestEntry(db, foreman.Id);
      result.nextAction = nextAction(latest, today);
      const [history] = await db.query(
        `SELECT a.Id, a.ActivityType, a.ActivityWhen, a.LocalDate, a.OutsideSite, a.Notes, p.Name AS ProjectName,
           (SELECT COUNT(*) FROM crewline_ActivityMembers am WHERE am.ActivityId = a.Id) AS CrewCount
         FROM crewline_Activities a JOIN crewline_Projects p ON p.Id = a.ProjectId
         WHERE a.ForemanMemberId = ? AND a.LocalDate >= ? ORDER BY a.ActivityWhen DESC, a.Id DESC`,
        [foreman.Id, addDays(today, -30)],
      );
      result.history = history;
    }

    if (services.hasRight(req.user, R.ManageUsers) || services.hasRight(req.user, R.ViewCosts)) {
      const [recent] = await db.query(
        `SELECT a.Id, a.ActivityType, a.ActivityWhen, a.LocalDate, a.OutsideSite, p.Name AS ProjectName,
           CONCAT(m.FirstName, ' ', m.LastName) AS ForemanName,
           (SELECT COUNT(*) FROM crewline_ActivityMembers am WHERE am.ActivityId = a.Id) AS CrewCount
         FROM crewline_Activities a JOIN crewline_Projects p ON p.Id = a.ProjectId JOIN crewline_Members m ON m.Id = a.ForemanMemberId
         WHERE a.TenantId = ? AND a.LocalDate >= ? ORDER BY a.ActivityWhen DESC LIMIT 50`,
        [tenant.Id, addDays(today, -7)],
      );
      result.recent = recent;
    }

    // Cost fields only with ViewCosts.
    if (services.hasRight(req.user, R.ViewCosts)) {
      const week = weekStart(today);
      const cost = await laborCostBetween(services, tenant, settings, week, addDays(week, 6));
      result.weekCost = { from: week, to: addDays(week, 6), total: cost.total, crewWithoutRate: cost.crewWithoutRate };
    }
    res.json(result);
  });

  router.get('/entry-context', requireAny(services, R.Foreman), async (req, res) => {
    const tenant = req.appCtx.tenant;
    const foreman = await currentForeman(services, req);
    if (!foreman) throw fail.forbidden('Your login is not linked to a crew member. Ask your manager.', 'NotAForeman');
    const settings = await tenantSettings(services, tenant);
    const today = localDateOf(clock.now(), settings.timeZone);
    const latest = await latestEntry(db, foreman.Id);
    const action = nextAction(latest, today);
    const [projects] = await db.query("SELECT Id, Name, Status FROM crewline_Projects WHERE TenantId = ? AND Status <> 'Completed' ORDER BY Name", [tenant.Id]);
    const [crew] = await db.query(
      'SELECT Id, FirstName, LastName, Classification FROM crewline_Members WHERE TenantId = ? AND Status = 1 AND Id <> ? ORDER BY LastName, FirstName',
      [tenant.Id, foreman.Id],
    );
    let openStart = null;
    if (action === 'EndOfDay') {
      const [rows] = await db.query(
        `SELECT am.MemberId, am.TimeIn, m.FirstName, m.LastName FROM crewline_ActivityMembers am
         JOIN crewline_Members m ON m.Id = am.MemberId WHERE am.ActivityId = ? AND am.MemberId <> ?`,
        [latest.Id, foreman.Id],
      );
      openStart = { id: latest.Id, projectId: latest.ProjectId, activityWhen: latest.ActivityWhen, crew: rows };
    }
    res.json({ nextAction: action, foreman: { id: foreman.Id, name: `${foreman.FirstName} ${foreman.LastName}` }, projects, crew, openStart, notesMaxLength: settings.notesMaxLength });
  });

  // A foreman's StartOfDay or EndOfDay, with a photo. The server stamps the time; the client never sends it.
  router.post('/activities', requireAny(services, R.Foreman), upload.single('photo'), async (req, res) => {
    const tenant = req.appCtx.tenant;
    const foreman = await currentForeman(services, req);
    if (!foreman) throw fail.forbidden('Your login is not linked to a crew member. Ask your manager.', 'NotAForeman');
    let data;
    try {
      data = JSON.parse(req.body?.data || '{}');
    } catch {
      throw fail.badRequest('The entry data is not valid JSON.', 'InvalidJson');
    }
    const input = parse(entrySchema, data);
    if (!req.file) throw fail.badRequest('A photo is required.', 'PhotoRequired');
    const settings = await tenantSettings(services, tenant);
    const photo = await processPhoto(req.file.buffer);
    const when = clock.now();
    const photoKeys = await storePhoto(services.storage, tenant.Id, when, photo, settings.timeZone);
    try {
      const result = await withTransaction(db, (conn) =>
        recordEntry(conn, { services, tenant, settings, foreman, input, when, manual: false, createdByUserId: req.user.id, photoKeys }),
      );
      res.status(201).json(result);
    } catch (error) {
      await Promise.allSettled([services.storage.delete(photoKeys.photoKey), services.storage.delete(photoKeys.thumbnailKey)]);
      throw error;
    }
  });

  // Photos stream through the API with the session cookie. Owner, ManageUsers and the owning foreman only.
  router.get('/activities/:id/photo', async (req, res) => {
    const tenant = req.appCtx.tenant;
    const [rows] = await db.query('SELECT * FROM crewline_Activities WHERE Id = ? AND TenantId = ?', [id(req.params.id), tenant.Id]);
    const activity = rows[0];
    if (!activity) throw fail.notFound();
    if (!services.hasRight(req.user, R.ManageUsers)) {
      const foreman = await currentForeman(services, req);
      if (!foreman || foreman.Id !== activity.ForemanMemberId) throw fail.forbidden();
    }
    const key = req.query.size === 'thumb' ? activity.ThumbnailKey : activity.PhotoKey;
    if (!key) throw fail.notFound('This entry has no photo.', 'NoPhoto');
    res.type('jpeg');
    res.set('Cache-Control', 'private, max-age=3600');
    (await services.storage.get(key)).on('error', () => res.destroy()).pipe(res);
  });
}
