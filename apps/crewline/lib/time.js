// Date helpers. Times are stored in UTC; dates are the tenant's local calendar dates (YYYY-MM-DD).

export const DEFAULT_TIME_ZONE = 'America/Chicago';

export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

// The calendar date of an instant in a time zone, daylight saving included.
export function localDateOf(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((p) => p.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function isDateString(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The Monday that starts the Monday-to-Sunday week holding this date.
export function weekStart(dateString) {
  const day = new Date(`${dateString}T00:00:00Z`).getUTCDay();
  return addDays(dateString, -((day + 6) % 7));
}

export function isMonday(dateString) {
  return isDateString(dateString) && weekStart(dateString) === dateString;
}

// Every Monday-to-Sunday week that starts within [from, to].
export function weekStartsBetween(from, to) {
  const weeks = [];
  let monday = weekStart(from);
  if (monday < from) monday = addDays(monday, 7);
  for (; monday <= to; monday = addDays(monday, 7)) weeks.push(monday);
  return weeks;
}

export function hoursBetween(start, end) {
  return Math.max(0, (new Date(end).getTime() - new Date(start).getTime()) / 3_600_000);
}
