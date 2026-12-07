// Browser helpers for Crewline pages. Every URL is built from the BasePath the platform provides.
// The UI kit (dialogs, lists, fields, formatting) is the platform's, shared so every screen matches.
export const boot = JSON.parse(document.getElementById('ciibo-bootstrap')?.textContent || '{}');
export const API = '/api/v1/crewline';
export const Rights = { Owner: 1, ManageUsers: 2, Foreman: 4, ViewCosts: 8, ManageProjects: 16 };

export { alertDialog, confirmDialog, FormDialog, ViewDialog } from '../../../platform/pages/ui/Dialog.jsx';
export { DataList } from '../../../platform/pages/ui/DataList.jsx';
export { CheckGroup, Field, MoneyInput, StateInput, ZipInput } from '../../../platform/pages/ui/fields.jsx';
export { ErrorMessage, Loading, useMessages, withWait } from '../../../platform/pages/ui/feedback.jsx';
export { AddMenu, Details, Panel, SectionButton, SectionGroup, SectionRow, StatusBadge } from '../../../platform/pages/ui/layout.jsx';
export {
  count, date, dateTime, describeError as errorText, money, monday, shiftDate, time, today,
} from '../../../platform/pages/ui/format.js';
import { withQuery } from '../../../platform/pages/api.js';

export function can(bit) {
  const rights = Number(boot.rights || 0);
  return (rights & Rights.Owner) !== 0 || (rights & bit) === bit;
}

export function url(path) {
  return `${boot.basePath || ''}${path}`;
}

// A 401 means the session has ended: go to sign in, then come back here.
export async function api(path, { method = 'GET', body, form, query } = {}) {
  const headers = { Accept: 'application/json' };
  if (boot.csrfToken) headers['X-CSRF-Token'] = boot.csrfToken;
  let payload = form;
  if (!form && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(url(withQuery(`${API}${path}`, query)), { method, headers, body: payload, credentials: 'same-origin' });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (response.status === 401) {
    window.location.href = url(`/?returnUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    return new Promise(() => {});
  }
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = data?.error?.code;
    error.fields = data?.error?.fields || [];
    throw error;
  }
  return data;
}

export const label = (type) => (type === 'StartOfDay' ? 'Start of day' : type === 'EndOfDay' ? 'End of day' : type);
