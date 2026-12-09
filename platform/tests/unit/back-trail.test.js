// The header's Back button follows the tab's trail of pages (platform/static/shell.js): it returns to the
// page you came through, never to one you did not visit.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../../src/config.js';

const SHELL = fs.readFileSync(path.join(ROOT_DIR, 'platform', 'static', 'shell.js'), 'utf8');
const ORIGIN = 'http://ciibo.com.localhost:3000';

// A tab: its sessionStorage outlives each page it loads.
function tab() {
  const store = new Map();
  const sessionStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  let current = null;

  // Loads a page as the server renders it: heading, and the server's one-step-up Back.
  function open(pathname, { heading, from = current?.pathname, type = 'navigate', serverBack = ['/', 'Dashboard'] } = {}) {
    if (current) current.leave();
    const elements = {
      'ciibo-bootstrap': { textContent: JSON.stringify({ basePath: '', user: { email: 'a@example.com' } }) },
      'page-title': { textContent: heading },
      'back-button': pathname === '/' ? null : { href: serverBack[0], attrs: {}, setAttribute(n, v) { this.attrs[n] = v; }, hasAttribute(n) { return n in this.attrs; } },
      'back-label': pathname === '/' ? null : { textContent: serverBack[1] },
    };
    const listeners = {};
    const window = { addEventListener: (name, fn) => { listeners[name] = fn; } };
    vm.runInNewContext(SHELL, {
      window,
      document: { getElementById: (id) => elements[id] || null, addEventListener() {}, referrer: from ? `${ORIGIN}${from}` : '' },
      location: { origin: ORIGIN, pathname, search: '' },
      sessionStorage,
      performance: { getEntriesByType: () => [{ type }] },
      URL,
      JSON,
    });
    current = {
      pathname,
      setHeading: (text) => { elements['page-title'].textContent = text; },
      leave: () => listeners.pagehide?.(),
      back: () => elements['back-button'] && [elements['back-button'].href, elements['back-label'].textContent],
    };
    return current;
  }
  return { open };
}

describe('the header Back button follows the pages you came through', () => {
  it('goes back to the tenants list when the tenant settings were opened from it', () => {
    const t = tab();
    t.open('/', { heading: 'Administration' });
    t.open('/applications', { heading: 'Applications' });
    t.open('/applications/1/tenants', { heading: 'Tenants' }).setHeading('Crewline tenants');
    const settings = t.open('/applications/1/tenants/1/settings', { heading: 'Settings' });
    expect(settings.back()).toEqual(['/applications/1/tenants', 'Crewline tenants']);
  });

  it('goes back to the tenant when the settings were opened from the tenant', () => {
    const t = tab();
    t.open('/', { heading: 'Administration' });
    t.open('/applications', { heading: 'Applications' });
    t.open('/applications/1/tenants', { heading: 'Tenants' });
    t.open('/applications/1/tenants/1', { heading: 'Tenant' }).setHeading('Acme');
    const settings = t.open('/applications/1/tenants/1/settings', { heading: 'Settings' });
    expect(settings.back()).toEqual(['/applications/1/tenants/1', 'Acme']);
  });

  it('cuts the trail when you go back, so Back keeps walking the way you came', () => {
    const t = tab();
    t.open('/', { heading: 'Administration' });
    t.open('/applications', { heading: 'Applications' });
    t.open('/applications/1/tenants', { heading: 'Tenants' });
    t.open('/applications/1/tenants/1/users', { heading: 'Users' });
    const tenants = t.open('/applications/1/tenants', { heading: 'Tenants' }); // pressed Back
    expect(tenants.back()).toEqual(['/applications', 'Applications']);
    const applications = t.open('/applications', { heading: 'Applications' });
    expect(applications.back()).toEqual(['/', 'Dashboard']);
  });

  it('keeps the server\'s one step up when the page is opened directly', () => {
    const t = tab();
    t.open('/', { heading: 'Administration' });
    const page = t.open('/applications/1/tenants/1/users', { heading: 'Users', from: null, serverBack: ['/applications/1/tenants/1', 'Tenant'] });
    expect(page.back()).toEqual(['/applications/1/tenants/1', 'Tenant']);
  });

  it('keeps the trail on a reload', () => {
    const t = tab();
    t.open('/', { heading: 'Administration' });
    t.open('/applications', { heading: 'Applications' });
    const page = t.open('/applications', { heading: 'Applications', type: 'reload' });
    expect(page.back()).toEqual(['/', 'Dashboard']);
  });
});
