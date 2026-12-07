import { CrewlineRights } from '../rights.js';
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../lib/time.js';

// Errors carry status, code and message; the platform's global handler formats them.
export class CrewlineError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const fail = {
  badRequest: (message, code = 'BadRequest', fields) => new CrewlineError(400, code, message, fields),
  forbidden: (message = 'You do not have access to this.', code = 'Forbidden') => new CrewlineError(403, code, message),
  notFound: (message = 'Not found.', code = 'NotFound') => new CrewlineError(404, code, message),
  conflict: (message, code = 'Conflict') => new CrewlineError(409, code, message),
};

export function parse(schema, value) {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw fail.badRequest(
      'Some fields are not valid.',
      'ValidationFailed',
      result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  return result.data;
}

export const id = (value) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw fail.notFound();
  return number;
};

// Route guard: the user needs at least one of the rights listed. Owner passes every check.
export function requireAny(services, ...bits) {
  return (req, res, next) => {
    if (!bits.some((bit) => services.hasRight(req.user, bit))) throw fail.forbidden();
    next();
  };
}

// Settings and the overtime rule that apply to the request's tenant.
export async function tenantSettings(services, tenant) {
  const scope = { tenantId: tenant.Id };
  const [timeZone, notesMax, radius] = await Promise.all([
    services.settings.get(scope, 'Timezone'),
    services.settings.get(scope, 'NotesMaxLength'),
    services.settings.get(scope, 'SiteRadiusDefaultMeters'),
  ]);
  const [rules] = await services.db.query('SELECT * FROM crewline_OvertimeRules WHERE StateCode = ?', [tenant.StateCode]);
  return {
    timeZone: timeZone && isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE,
    notesMaxLength: Number(notesMax) || 4000,
    siteRadiusDefaultMeters: Number(radius) || 150,
    overtimeRule: rules[0] || { DailyOvertimeHours: null, DailyDoubleTimeHours: null, WeeklyOvertimeHours: 40, OvertimeMultiplier: 1.5, DoubleTimeMultiplier: 2 },
  };
}

// The signed-in user's crew member record, when they are a foreman of this tenant.
export async function currentForeman(services, req) {
  if (!services.hasRight(req.user, CrewlineRights.Foreman) && !services.hasRight(req.user, CrewlineRights.Owner)) return null;
  const [rows] = await services.db.query('SELECT * FROM crewline_Members WHERE TenantId = ? AND UserId = ? AND Status = 1', [
    req.appCtx.tenant.Id,
    req.user.id,
  ]);
  return rows[0] || null;
}

export async function isDateLocked(db, tenantId, localDate) {
  const [rows] = await db.query(
    "SELECT Id FROM crewline_PayPeriods WHERE TenantId = ? AND Status = 'Locked' AND StartDate <= ? AND EndDate >= ? LIMIT 1",
    [tenantId, localDate, localDate],
  );
  return rows.length > 0;
}

export async function assertDateOpen(db, tenantId, localDate) {
  if (await isDateLocked(db, tenantId, localDate)) {
    throw fail.conflict('That date is in a locked pay period. Record a correction as an adjustment instead.', 'PeriodLocked');
  }
}

// Every admin edit writes a crewline_AuditLog row with the old and new values.
export async function audit(db, { tenantId, userId, action, entityName, entityId, before = null, after = null }) {
  await db.query(
    'INSERT INTO crewline_AuditLog (TenantId, UserId, Action, EntityName, EntityId, Details) VALUES (?, ?, ?, ?, ?, ?)',
    [tenantId, userId, action, entityName, entityId == null ? null : String(entityId), JSON.stringify({ before, after })],
  );
}

export async function withTransaction(db, fn) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
