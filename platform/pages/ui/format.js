// Display formatting shared by every page. Null or invalid values show as an em dash.

const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function money(value) {
  const number = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(number) ? '—' : moneyFormat.format(number);
}

export function count(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : '—';
}

export function dateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function time(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// A YYYY-MM-DD date shown as written, without a time-zone shift.
export function date(value) {
  if (!value) return '—';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '—';
  return new Date(y, m - 1, d).toLocaleDateString([], { dateStyle: 'medium' });
}

export const plural = (n, one, many = `${one}s`) => (Number(n) === 1 ? one : many);

// The readable text of an API error, with its field problems.
export function describeError(error) {
  if (!error) return '';
  const fields = error.fields?.length ? ` (${error.fields.map((f) => `${f.path}: ${f.message}`).join('; ')})` : '';
  return `${error.message}${fields}`;
}

// Local calendar dates as YYYY-MM-DD.
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shiftDate(dateString, days) {
  const d = new Date(`${dateString}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function monday(dateString) {
  const day = new Date(`${dateString}T00:00:00Z`).getUTCDay();
  return shiftDate(dateString, -((day + 6) % 7));
}
