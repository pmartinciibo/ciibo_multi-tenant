import crypto from 'node:crypto';
import sharp from 'sharp';
import { assertDateOpen, fail } from './common.js';
import { busyMembers, canInsertEntry, checkEndCrew, NextAction, nextAction } from '../lib/rules.js';
import { isOutsideSite } from '../lib/site.js';
import { localDateOf } from '../lib/time.js';

// Re-encodes a photo: orientation applied from EXIF, EXIF then dropped (sharp drops metadata by default).
export async function processPhoto(buffer) {
  try {
    const full = await sharp(buffer).rotate().resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    const thumb = await sharp(buffer).rotate().resize(320, 320, { fit: 'cover' }).jpeg({ quality: 75 }).toBuffer();
    return { full, thumb };
  } catch {
    throw fail.badRequest('The photo could not be read. Take it again.', 'InvalidPhoto');
  }
}

// Keys: apps/crewline/{tenantId}/{YYYY}/{MM}/{uuid}.jpg and {uuid}-thumb.jpg, by the tenant's local date of the upload.
export async function storePhoto(storage, tenantId, when, photo, timeZone) {
  const [year, month] = localDateOf(when, timeZone).split('-');
  const base = `apps/crewline/${tenantId}/${year}/${month}/${crypto.randomUUID()}`;
  const photoKey = `${base}.jpg`;
  const thumbnailKey = `${base}-thumb.jpg`;
  await storage.put(photoKey, photo.full, 'image/jpeg');
  await storage.put(thumbnailKey, photo.thumb, 'image/jpeg');
  return { photoKey, thumbnailKey };
}

// The foreman's entries immediately before and after an instant, locked for the transaction.
export async function neighbours(conn, foremanMemberId, when, excludeId = 0) {
  const [previous] = await conn.query(
    `SELECT * FROM crewline_Activities WHERE ForemanMemberId = ? AND ActivityWhen <= ? AND Id <> ?
     ORDER BY ActivityWhen DESC, Id DESC LIMIT 1 FOR UPDATE`,
    [foremanMemberId, when, excludeId],
  );
  const [next] = await conn.query(
    `SELECT * FROM crewline_Activities WHERE ForemanMemberId = ? AND ActivityWhen > ? AND Id <> ?
     ORDER BY ActivityWhen ASC, Id ASC LIMIT 1 FOR UPDATE`,
    [foremanMemberId, when, excludeId],
  );
  return { previous: previous[0] || null, next: next[0] || null };
}

async function loadMembers(conn, tenantId, memberIds) {
  if (!memberIds.length) return [];
  const [rows] = await conn.query('SELECT * FROM crewline_Members WHERE TenantId = ? AND Id IN (?) AND Status = 1', [tenantId, memberIds]);
  if (rows.length !== memberIds.length) throw fail.badRequest('One or more crew members are unknown or disabled.', 'InvalidMember');
  return rows;
}

// Records a StartOfDay or EndOfDay. Foremen record "now" (manual = false); a user with ManageUsers
// may add a missed entry at a chosen time (manual = true). Both go through the same rules.
export async function recordEntry(conn, { services, tenant, settings, foreman, input, when, manual, createdByUserId, photoKeys }) {
  const tz = settings.timeZone;
  const localDate = localDateOf(when, tz);
  await assertDateOpen(conn, tenant.Id, localDate);
  const { previous, next } = await neighbours(conn, foreman.Id, when);

  if (manual) {
    const problem = canInsertEntry({ type: input.type, previous, next, startLocalDate: previous?.LocalDate, localDate });
    if (problem) throw fail.conflict(problem, 'EntryOutOfOrder');
  } else {
    const expected = nextAction(previous, localDate);
    if (expected === NextAction.CallOwner) {
      throw fail.conflict('Your last start of day has no end. Call the owner to add the missing end of day.', 'CallOwner');
    }
    if (expected !== input.type) throw fail.conflict(`The next entry must be ${expected}.`, 'EntryOutOfOrder');
  }

  if (input.notes && input.notes.length > settings.notesMaxLength) {
    throw fail.badRequest(`Notes are limited to ${settings.notesMaxLength} characters.`, 'NotesTooLong');
  }

  if (input.type === 'StartOfDay') {
    const [projects] = await conn.query("SELECT * FROM crewline_Projects WHERE Id = ? AND TenantId = ? AND Status <> 'Completed'", [
      input.projectId,
      tenant.Id,
    ]);
    const project = projects[0];
    if (!project) throw fail.badRequest('Choose an open project.', 'InvalidProject');

    const memberIds = [...new Set([foreman.Id, ...input.memberIds])];
    const members = await loadMembers(conn, tenant.Id, memberIds);
    const [assignments] = await conn.query(
      `SELECT am.MemberId, am.TimeIn, am.TimeOut FROM crewline_ActivityMembers am
       JOIN crewline_Activities a ON a.Id = am.ActivityId
       WHERE a.TenantId = ? AND a.ActivityType = 'StartOfDay' AND am.MemberId IN (?) FOR UPDATE`,
      [tenant.Id, memberIds],
    );
    const busy = busyMembers(memberIds, assignments, when);
    if (busy.length) throw fail.conflict(`Already on another crew at this time: ${busy.map((mid) => members.find((m) => m.Id === mid)?.FirstName || mid).join(', ')}.`, 'MemberBusy');

    const outside = isOutsideSite({ project, latitude: input.latitude, longitude: input.longitude, defaultRadiusMeters: settings.siteRadiusDefaultMeters });
    const [result] = await conn.query(
      `INSERT INTO crewline_Activities (TenantId, ForemanMemberId, ProjectId, ActivityType, ActivityWhen, LocalDate, Latitude, Longitude,
         LocationAccuracy, OutsideSite, PhotoKey, ThumbnailKey, Notes, CreatedByUserId)
       VALUES (?, ?, ?, 'StartOfDay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [tenant.Id, foreman.Id, project.Id, when, localDate, input.latitude ?? null, input.longitude ?? null, input.accuracy ?? null,
        outside ? 1 : 0, photoKeys?.photoKey ?? null, photoKeys?.thumbnailKey ?? null, input.notes || null, createdByUserId],
    );
    // Each member's pay type, rate and classification are copied now; later rate changes never alter past cost.
    for (const member of members) {
      await conn.query(
        `INSERT INTO crewline_ActivityMembers (ActivityId, MemberId, TimeIn, PayTypeSnapshot, RateSnapshot, ClassificationSnapshot)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [result.insertId, member.Id, when, member.PayType, member.Rate, member.Classification],
      );
    }
    return { id: result.insertId, localDate, outsideSite: outside };
  }

  // EndOfDay: closes the open start.
  const start = previous;
  if (!start || start.ActivityType !== 'StartOfDay') throw fail.conflict('There is no open start of day.', 'NoOpenStart');
  if (new Date(when) <= new Date(start.ActivityWhen)) throw fail.badRequest('The end must come after the start.', 'EndBeforeStart');
  const [startRows] = await conn.query('SELECT * FROM crewline_ActivityMembers WHERE ActivityId = ? FOR UPDATE', [start.Id]);
  const endMembers = input.members.some((m) => m.memberId === foreman.Id) ? input.members : [...input.members, { memberId: foreman.Id }];
  const { errors, leftOff } = checkEndCrew({ startRows, endMembers, foremanMemberId: foreman.Id, endTime: when, notes: input.notes });
  if (errors.length) throw fail.badRequest(errors.join(' '), 'InvalidEndCrew');

  const [projects] = await conn.query('SELECT * FROM crewline_Projects WHERE Id = ?', [start.ProjectId]);
  const outside = isOutsideSite({ project: projects[0], latitude: input.latitude, longitude: input.longitude, defaultRadiusMeters: settings.siteRadiusDefaultMeters });
  const [result] = await conn.query(
    `INSERT INTO crewline_Activities (TenantId, ForemanMemberId, ProjectId, ActivityType, ActivityWhen, LocalDate, StartActivityId, Latitude,
       Longitude, LocationAccuracy, OutsideSite, PhotoKey, ThumbnailKey, Notes, CreatedByUserId)
     VALUES (?, ?, ?, 'EndOfDay', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tenant.Id, foreman.Id, start.ProjectId, when, localDate, start.Id, input.latitude ?? null, input.longitude ?? null,
      input.accuracy ?? null, outside ? 1 : 0, photoKeys?.photoKey ?? null, photoKeys?.thumbnailKey ?? null, input.notes || null, createdByUserId],
  );

  for (const row of startRows) {
    const ending = endMembers.find((m) => m.memberId === row.MemberId);
    // Members left off the end crew get no hours until a manager corrects their times.
    const timeOut = ending ? (ending.timeOut ? new Date(ending.timeOut) : when) : row.TimeIn;
    await conn.query('UPDATE crewline_ActivityMembers SET TimeOut = ? WHERE Id = ?', [timeOut, row.Id]);
    if (ending) {
      await conn.query(
        `INSERT INTO crewline_ActivityMembers (ActivityId, MemberId, TimeIn, TimeOut, PayTypeSnapshot, RateSnapshot, ClassificationSnapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [result.insertId, row.MemberId, row.TimeIn, timeOut, row.PayTypeSnapshot, row.RateSnapshot, row.ClassificationSnapshot],
      );
    }
  }
  return { id: result.insertId, localDate, outsideSite: outside, leftOff };
}
