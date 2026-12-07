// Shared browser helpers for the platform bundle.
export const boot = JSON.parse(document.getElementById('ciibo-bootstrap')?.textContent || '{}');
export { describeError as errorText } from './ui/format.js';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields || [];
  }
}

// A path with query parameters; empty, null and undefined values are left out.
export function withQuery(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') query.set(key, value);
  const text = query.toString();
  return text ? `${path}${path.includes('?') ? '&' : '?'}${text}` : path;
}

// Sends the browser to sign in, then back to this page.
export function signInAgain() {
  const here = `${window.location.pathname}${window.location.search}`;
  window.location.href = `${boot.basePath || ''}/?returnUrl=${encodeURIComponent(here)}`;
}

// Every URL is built from the BasePath, so the same code works on /{tenant}/ paths and tenant subdomains.
// A 401 means the session has ended: go to sign in. A 403 is shown to the user as an error.
export async function api(path, { method = 'GET', body, form, query } = {}) {
  const headers = { Accept: 'application/json' };
  if (boot.csrfToken) headers['X-CSRF-Token'] = boot.csrfToken;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${boot.basePath || ''}${withQuery(path, query)}`, { method, headers, body: payload, credentials: 'same-origin' });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (response.status === 401 && boot.page !== 'login') {
    signInAgain();
    return new Promise(() => {});
  }
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}
