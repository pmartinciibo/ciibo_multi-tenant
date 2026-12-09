// The root admin's page URLs: a hierarchy under the dashboard, with ids in the path, not the query string.
import { describe, expect, it } from 'vitest';
import { adminBackTo, adminTitle } from '../../src/pages/handler.js';
import { parentPath, renderShell } from '../../src/pages/render.js';

describe('the header Back button names where it goes', () => {
  const ctx = { basePath: '', scope: 'Root', tenant: null, application: null };
  const user = { email: 'a@example.com' };
  const back = (options) => /<a class="back-button"[^>]*>(.*?)<\/a>/.exec(renderShell({ ctx, user, title: 'X', body: '', ...options }))[1].replace(/<[^>]+>/g, '');

  it('calls "/" the Dashboard', () => {
    expect(back({ backTo: '/', backLabel: 'Administration' })).toBe('← Back to Dashboard');
  });

  it('uses the parent page title', () => {
    expect(back({ backTo: '/applications', backLabel: 'Applications' })).toBe('← Back to Applications');
  });

  it('never shows a bare "Back"', () => {
    expect(back({ backTo: '/somewhere' })).not.toBe('← Back');
  });
});

// With no trail of pages in the tab (static/shell.js), Back goes one step up.
describe('the header Back button, opened directly, goes one step up', () => {
  it.each([
    ['/settings', '/'],
    ['/applications', '/'],
    ['/applications/3/tenants', '/applications'],
    ['/applications/3/roles', '/applications'],
    ['/applications/3/settings', '/applications'],
    ['/applications/3/tenants/7', '/applications/3/tenants'],
    ['/applications/3/tenants/7/settings', '/applications/3/tenants/7'],
    ['/applications/3/tenants/7/users', '/applications/3/tenants/7'],
    ['/applications/3/tenants/7/users/12', '/applications/3/tenants/7/users'],
    ['/applications/3/tenants/7/users/12/settings', '/applications/3/tenants/7/users/12'],
    ['/applications/3/tenants/', '/applications'],
  ])('from %s to %s', (path, parent) => {
    expect(adminBackTo(path)).toBe(parent);
  });

  it('takes application pages up one segment', () => {
    expect(parentPath('/crew')).toBe('/');
    expect(parentPath('/')).toBe('/');
  });
});

describe('admin page paths', () => {
  it.each([
    ['/', 'Administration'],
    ['/settings', 'Settings'],
    ['/root-users', 'Root users'],
    ['/applications', 'Applications'],
    ['/applications/3/settings', 'Settings'],
    ['/applications/3/roles', 'Roles'],
    ['/applications/3/tenants', 'Tenants'],
    ['/applications/3/tenants/7', 'Tenant'],
    ['/applications/3/tenants/7/settings', 'Settings'],
    ['/applications/3/tenants/7/users', 'Users'],
    ['/applications/3/tenants/7/users/12', 'User'],
    ['/applications/3/tenants/7/users/12/settings', 'Settings'],
    ['/applications/3/tenants/', 'Tenants'],
  ])('serves %s', (path, title) => {
    expect(adminTitle(path)).toBe(title);
  });

  it.each(['/applications/3', '/tenants', '/tenants/7', '/tenants/7/users', '/applications/x', '/applications/3/users', '/applications/3/tenants/7/roles'])(
    'does not serve %s',
    (path) => {
      expect(adminTitle(path)).toBeNull();
    },
  );
});
