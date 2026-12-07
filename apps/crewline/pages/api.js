// Browser helpers for Crewline pages. Every URL is built from the BasePath the platform provides.
export const boot = JSON.parse(document.getElementById('ciibo-bootstrap')?.textContent || '{}');
export const API = '/api/v1/crewline';
export const Rights = { Owner: 1, ManageUsers: 2, Foreman: 4, ViewCosts: 8, ManageProjects: 16 };

export function can(bit) {
  const rights = Number(boot.rights || 0);
  return (rights & Rights.Owner) !== 0 || (rights & bit) === bit;
}

export function url(path) {
  return `${boot.basePath || ''}${path}`;
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Accept: 'application/json' };
  if (boot.csrfToken) headers['X-CSRF-Token'] = boot.csrfToken;
  let payload = form;
  if (!form && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(url(`${API}${path}`), { method, headers, body: payload, credentials: 'same-origin' });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Request failed (${response.status})`);
    error.code = data?.error?.code;
    error.fields = data?.error?.fields || [];
    throw error;
  }
  return data;
}

export function errorText(error) {
  if (!error) return '';
  return error.fields?.length ? `${error.message} (${error.fields.map((f) => `${f.path}: ${f.message}`).join('; ')})` : error.message;
}

export const money = (value) => (value == null ? '—' : Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
export const time = (value) => (value ? new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
export const dateTime = (value) => (value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const label = (type) => (type === 'StartOfDay' ? 'Start of day' : type === 'EndOfDay' ? 'End of day' : type);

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
