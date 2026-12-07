// Crewline time and activity rules, kept free of I/O so they are unit tested directly.

export const NextAction = Object.freeze({
  StartOfDay: 'StartOfDay',
  EndOfDay: 'EndOfDay',
  CallOwner: 'CallOwner',
});

// The next action follows from the foreman's latest entry (ordered by ActivityWhen, then Id).
export function nextAction(latestEntry, todayLocalDate) {
  if (!latestEntry || latestEntry.ActivityType === 'EndOfDay') return NextAction.StartOfDay;
  return latestEntry.LocalDate === todayLocalDate ? NextAction.EndOfDay : NextAction.CallOwner;
}

export function latestOf(entries) {
  return [...entries].sort((a, b) => new Date(b.ActivityWhen) - new Date(a.ActivityWhen) || b.Id - a.Id)[0] || null;
}

// Where a manually added entry may go: it must keep the foreman's entries alternating.
export function canInsertEntry({ type, previous, next, startLocalDate, localDate }) {
  if (type === 'StartOfDay') {
    if (previous && previous.ActivityType === 'StartOfDay') return 'The previous entry is a start with no end.';
    if (next && next.ActivityType === 'EndOfDay') return 'The next entry is an end that belongs to another start.';
    return null;
  }
  if (!previous || previous.ActivityType !== 'StartOfDay') return 'An end of day needs an open start before it.';
  if (startLocalDate !== localDate) return 'An end of day must fall on the same date as its start. Shifts never cross midnight.';
  if (next && next.ActivityType === 'EndOfDay') return 'The next entry is already an end of day.';
  return null;
}

// Members who are on another open crew at this instant. A member never works two crews at once.
export function busyMembers(memberIds, assignments, at) {
  const instant = new Date(at).getTime();
  const busy = new Set();
  for (const row of assignments) {
    if (!memberIds.includes(row.MemberId)) continue;
    const timeIn = new Date(row.TimeIn).getTime();
    const timeOut = row.TimeOut ? new Date(row.TimeOut).getTime() : Infinity;
    if (timeIn <= instant && instant < timeOut) busy.add(row.MemberId);
  }
  return [...busy];
}

// The EndOfDay crew is a subset of the StartOfDay crew; notes are required when anyone is left off.
// An early TimeOut must fall between the start and the end.
export function checkEndCrew({ startRows, endMembers, foremanMemberId, endTime, notes }) {
  const errors = [];
  const startById = new Map(startRows.map((row) => [row.MemberId, row]));
  const seen = new Set();
  for (const member of endMembers) {
    if (seen.has(member.memberId)) errors.push(`Member ${member.memberId} is listed twice.`);
    seen.add(member.memberId);
    const start = startById.get(member.memberId);
    if (!start) {
      errors.push(`Member ${member.memberId} was not on the starting crew.`);
      continue;
    }
    if (member.timeOut) {
      const out = new Date(member.timeOut).getTime();
      if (Number.isNaN(out) || out <= new Date(start.TimeIn).getTime() || out > new Date(endTime).getTime()) {
        errors.push(`The departure time for member ${member.memberId} must fall between the start and the end.`);
      }
    }
  }
  const leftOff = startRows.map((row) => row.MemberId).filter((id) => id !== foremanMemberId && !seen.has(id));
  if (leftOff.length && !(notes && notes.trim())) errors.push('Notes are required when anyone is left off the end-of-day crew.');
  return { errors, leftOff };
}

// An edit keeps an entry between the foreman's neighbouring entries, and an end on its start's date.
export function editBounds({ previous, next }) {
  return {
    after: previous ? new Date(previous.ActivityWhen).toISOString() : null,
    before: next ? new Date(next.ActivityWhen).toISOString() : null,
  };
}

export function withinBounds(when, bounds) {
  const time = new Date(when).getTime();
  if (bounds.after && time <= new Date(bounds.after).getTime()) return false;
  if (bounds.before && time >= new Date(bounds.before).getTime()) return false;
  return true;
}
