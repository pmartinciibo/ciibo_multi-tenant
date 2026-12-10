import { z } from 'zod';
import { CrewlineRights as R } from '../rights.js';
import { computeLaborCost } from '../lib/cost.js';
import { addDays, isDateString, weekStart, weekStartsBetween } from '../lib/time.js';
import { fail, parse, requireAny, tenantSettings } from './common.js';

export const rangeSchema = z
  .object({ from: z.string().refine(isDateString, 'Use YYYY-MM-DD.'), to: z.string().refine(isDateString, 'Use YYYY-MM-DD.') })
  .refine((range) => range.from <= range.to, 'from must not be after to.');

// Closed shifts come from the StartOfDay crew rows, which hold each member's TimeIn and TimeOut.
async function shiftsBetween(db, tenantId, from, to) {
  const [rows] = await db.query(
    `SELECT am.ActivityId, am.MemberId, am.TimeIn, am.TimeOut, am.PayTypeSnapshot, am.RateSnapshot, a.LocalDate, a.ProjectId,
       m.FirstName, m.LastName, m.Classification, p.Name AS ProjectName
     FROM crewline_ActivityMembers am
     JOIN crewline_Activities a ON a.Id = am.ActivityId AND a.ActivityType = 'StartOfDay'
     JOIN crewline_Members m ON m.Id = am.MemberId
     JOIN crewline_Projects p ON p.Id = a.ProjectId
     WHERE a.TenantId = ? AND a.LocalDate BETWEEN ? AND ?
     ORDER BY am.TimeIn`,
    [tenantId, from, to],
  );
  return rows;
}

// Weekly foremen are paid for every week they are enabled, even a week with no entries:
// the snapshot from the first entry that week, or the current Rate when there is none.
async function weeklyPayBetween(db, tenantId, from, to, shifts) {
  const [members] = await db.query("SELECT Id, Rate FROM crewline_Members WHERE TenantId = ? AND PayType = 'Weekly' AND Status = 1", [tenantId]);
  const weeks = weekStartsBetween(from, to);
  const pay = [];
  for (const member of members) {
    for (const monday of weeks) {
      const first = shifts.find((s) => s.MemberId === member.Id && s.PayTypeSnapshot === 'Weekly' && weekStart(s.LocalDate) === monday);
      pay.push({ memberId: member.Id, weekStart: monday, rate: first ? first.RateSnapshot : member.Rate, group: `week:${member.Id}:${monday}` });
    }
  }
  return pay;
}

export async function laborCostBetween(services, tenant, settings, from, to) {
  const { db } = services;
  // Overtime weeks run Monday to Sunday, so shifts are loaded from the start of the first week.
  const shifts = await shiftsBetween(db, tenant.Id, weekStart(from), to);
  const [adjustments] = await db.query(
    `SELECT ad.MemberId, ad.Amount, ad.Hours FROM crewline_Adjustments ad JOIN crewline_PayPeriods pp ON pp.Id = ad.PayPeriodId
     WHERE ad.TenantId = ? AND pp.StartDate BETWEEN ? AND ?`,
    [tenant.Id, from, to],
  );
  // Days before `from` in the same week count toward weekly overtime but are not reported.
  const inRange = computeLaborCost({
    shifts: shifts.map((s) => ({
      memberId: s.MemberId, projectId: s.ProjectId, payType: s.PayTypeSnapshot, rate: s.RateSnapshot, localDate: s.LocalDate, timeIn: s.TimeIn, timeOut: s.TimeOut,
      group: `activity:${s.ActivityId}`,
    })),
    weeklyPay: await weeklyPayBetween(db, tenant.Id, from, to, shifts),
    adjustments: adjustments.map((a) => ({ memberId: a.MemberId, amount: a.Amount, hours: a.Hours })),
    rule: settings.overtimeRule,
    countFrom: from,
  });
  const names = new Map(shifts.map((s) => [s.MemberId, `${s.FirstName} ${s.LastName}`]));
  const projectNames = new Map(shifts.map((s) => [s.ProjectId, s.ProjectName]));
  return {
    ...inRange,
    members: inRange.members.map((m) => ({ ...m, name: names.get(m.memberId) || `Member ${m.memberId}` })),
    projects: inRange.projects.map((p) => ({ ...p, name: projectNames.get(p.projectId) })),
    shifts: shifts.filter((s) => s.LocalDate >= from),
  };
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// Labor cost, the CSV export and the location map.
export function registerReportRoutes(router, { services }) {
  const { db } = services;

  router.get('/reports/labor-cost', requireAny(services, R.ViewCosts), async (req, res) => {
    const { from, to } = parse(rangeSchema, req.query);
    const tenant = req.appCtx.tenant;
    const settings = await tenantSettings(services, tenant);
    const { shifts, ...report } = await laborCostBetween(services, tenant, settings, from, to);
    res.json({ from, to, stateCode: tenant.StateCode, ...report });
  });

  router.get('/exports/hours.csv', requireAny(services, R.ViewCosts), async (req, res) => {
    const { from, to } = parse(rangeSchema, req.query);
    const tenant = req.appCtx.tenant;
    const settings = await tenantSettings(services, tenant);
    const report = await laborCostBetween(services, tenant, settings, from, to);
    const lines = [['Date', 'Member', 'Classification', 'Project', 'Pay type', 'Rate', 'Time in (UTC)', 'Time out (UTC)', 'Hours'].join(',')];
    for (const s of report.shifts) {
      const hours = s.TimeOut ? ((new Date(s.TimeOut) - new Date(s.TimeIn)) / 3_600_000).toFixed(2) : '';
      lines.push([s.LocalDate, `${s.FirstName} ${s.LastName}`, s.Classification, s.ProjectName, s.PayTypeSnapshot, s.RateSnapshot,
        new Date(s.TimeIn).toISOString(), s.TimeOut ? new Date(s.TimeOut).toISOString() : '', hours].map(csvCell).join(','));
    }
    lines.push('');
    lines.push(['Member', 'Regular hours', 'Overtime hours', 'Double-time hours', 'Hourly cost', 'Daily cost', 'Weekly cost', 'Adjustments', 'Total'].join(','));
    for (const m of report.members) {
      lines.push([m.name, m.regularHours, m.overtimeHours, m.doubleTimeHours, m.hourlyCost, m.dailyCost, m.weeklyCost, m.adjustments, m.total].map(csvCell).join(','));
    }
    lines.push(['Total', '', '', '', '', '', '', '', report.total].map(csvCell).join(','));
    res.set('Content-Disposition', `attachment; filename="crewline-hours-${from}-to-${to}.csv"`);
    res.type('text/csv').send(lines.join('\r\n'));
  });

  // Paged, sorted and searched on the server: page, pageSize, sort, sortDir, search, from, to, site.
  router.get('/map/activities', requireAny(services, R.ManageUsers), async (req, res) => {
    const { from, to } = parse(rangeSchema, { from: req.query.from, to: req.query.to });
    if (addDays(from, 366) < to) throw fail.badRequest('Choose a range of a year or less.', 'RangeTooLong');
    const site = req.query.site === 'Outside' ? 1 : req.query.site === 'Inside' ? 0 : null;
    res.json(await services.pagedList(req.query, {
      select: `a.Id, a.ActivityType, a.ActivityWhen, a.LocalDate, a.Latitude, a.Longitude, a.LocationAccuracy, a.OutsideSite,
        p.Name AS ProjectName, p.SiteLatitude, p.SiteLongitude, CONCAT(m.FirstName, ' ', m.LastName) AS ForemanName`,
      from: 'crewline_Activities a JOIN crewline_Projects p ON p.Id = a.ProjectId JOIN crewline_Members m ON m.Id = a.ForemanMemberId',
      where: 'a.TenantId = ? AND a.LocalDate BETWEEN ? AND ? AND a.Latitude IS NOT NULL AND (? IS NULL OR a.OutsideSite = ?)',
      params: [req.appCtx.tenant.Id, from, to, site, site],
      sorts: {
        when: 'a.ActivityWhen',
        type: 'a.ActivityType',
        foreman: "CONCAT(m.LastName, ' ', m.FirstName)",
        project: 'p.Name',
        location: 'a.Latitude',
        accuracy: 'a.LocationAccuracy',
        site: 'a.OutsideSite',
      },
      defaultSort: { key: 'when', dir: 'desc' },
      search: ["CONCAT(m.FirstName, ' ', m.LastName)", 'p.Name'],
      idColumn: 'a.Id',
    }));
  });
}
