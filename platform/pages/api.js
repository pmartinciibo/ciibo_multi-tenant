// Shared browser helpers for the platform and application bundles.
export const boot = JSON.parse(document.getElementById('ciibo-bootstrap')?.textContent || '{}');

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields || [];
  }
}

// Every URL is built from the BasePath, so the same code works on /{tenant}/ paths and tenant subdomains.
export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Accept: 'application/json' };
  if (boot.csrfToken) headers['X-CSRF-Token'] = boot.csrfToken;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${boot.basePath || ''}${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

export function errorText(error) {
  if (!error) return '';
  const fields = error.fields?.length ? ` (${error.fields.map((f) => `${f.path}: ${f.message}`).join('; ')})` : '';
  return `${error.message}${fields}`;
}
