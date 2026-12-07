// Admin settings API at each level (platform, application, tenant, user), with stub services: no database.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createSilentLogger } from '../../src/logger.js';

const HOST = 'ciibo.com.localhost:3000';
const COOKIE = 'ciibo_session=root-token';
const CSRF = 'csrf-for-root';

const root = { Id: 1, Scope: 'Root', Status: 'Active', EmailAddress: 'root@example.com' };
const tenants = { 10: { Id: 10, ApplicationId: 1, Name: 'Acme' }, 20: { Id: 20, ApplicationId: 2, Name: 'Other' } };
const users = { 1: root, 100: { Id: 100, Scope: 'ApplicationTenant', ApplicationId: 1, TenantId: 10 } };

let stored;
let audits;
const key = ({ applicationId, tenantId, userId }) => `${applicationId || 0}|${tenantId || 0}|${userId || 0}`;

const services = {
  storage: { isLocal: false },
  sessions: { find: async (token) => (token === 'root-token' ? { UserId: 1 } : null), csrfToken: () => CSRF },
  users: {
    getById: async (id) => users[id] || null,
    principal: async (user) => ({ id: user.Id, isRoot: true, rights: 0 }),
  },
  applications: { get: async (id) => ([1, 2].includes(id) ? { Id: id } : null) },
  tenants: { get: async (id) => tenants[id] || null },
  settings: {
    list: async (level) => {
      const items = Object.entries(stored[key(level)] || {}).map(([Name, Value], i) => ({ Id: i + 1, Name, Value }));
      return { items, pagination: { Page: 1, PageSize: 50, TotalCount: items.length, HasNext: false } };
    },
    set: async (level, name, value) => {
      stored[key(level)] = { ...(stored[key(level)] || {}), [name]: value };
    },
    remove: async (level, name) => {
      const had = Boolean(stored[key(level)]?.[name]);
      if (had) delete stored[key(level)][name];
      return had;
    },
  },
  audit: { record: async (entry) => audits.push(entry) },
};
const registry = { listApplications: async () => [], findTenant: async () => null, appModule: async () => ({ topLevelPaths: () => [] }) };
const app = createApp({ config: loadConfig({ ENVIRONMENT: 'Development', ROOT_DOMAIN: 'ciibo.com' }), services, registry, logger: createSilentLogger() });

const get = (query = '') => request(app).get(`/api/v1/platform/admin/settings${query}`).set('Host', HOST).set('Cookie', COOKIE);
const send = (method, body) => request(app)[method]('/api/v1/platform/admin/settings').set('Host', HOST).set('Cookie', COOKIE).set('X-CSRF-Token', CSRF).send(body);

beforeEach(() => {
  stored = {};
  audits = [];
});

describe('admin settings', () => {
  it('keeps each level separate', async () => {
    await send('put', { name: 'SupportEmail', value: 'help@ciibo.com' }).expect(200);
    await send('put', { applicationId: 1, name: 'Timezone', value: 'America/Chicago' }).expect(200);
    await send('put', { applicationId: 1, tenantId: 10, name: 'Timezone', value: 'America/Denver' }).expect(200);
    await send('put', { applicationId: 1, tenantId: 10, userId: 100, name: 'Theme', value: 'dark' }).expect(200);

    expect((await get()).body.items.map((s) => s.Name)).toEqual(['SupportEmail']);
    expect((await get('?applicationId=1')).body.items).toMatchObject([{ Name: 'Timezone', Value: 'America/Chicago' }]);
    expect((await get('?applicationId=1&tenantId=10')).body.items).toMatchObject([{ Name: 'Timezone', Value: 'America/Denver' }]);
    expect((await get('?applicationId=1&tenantId=10&userId=100')).body.items).toMatchObject([{ Name: 'Theme', Value: 'dark' }]);
    expect(audits.map((a) => a.entityId)).toEqual(['SupportEmail', 'Timezone', 'Timezone', 'user:100:Theme']);
  });

  it('rejects a level whose parts do not belong together', async () => {
    expect((await get('?userId=100')).body.error.code).toBe('InvalidSettingLevel');
    expect((await get('?tenantId=10')).body.error.code).toBe('InvalidSettingLevel');
    expect((await get('?applicationId=2&tenantId=10')).status).toBe(404);
    expect((await get('?applicationId=1&tenantId=20')).status).toBe(404);
    expect((await get('?applicationId=9')).status).toBe(404);
    expect((await get('?applicationId=abc')).status).toBe(400);
  });

  it('validates setting names', async () => {
    const res = await send('put', { name: '1 bad name', value: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ValidationFailed');
  });

  it('deletes a setting, and answers 404 for one that is not there', async () => {
    await send('put', { applicationId: 1, name: 'NotesMaxLength', value: '4000' }).expect(200);
    const res = await send('delete', { applicationId: 1, name: 'NotesMaxLength' });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect((await send('delete', { applicationId: 1, name: 'NotesMaxLength' })).status).toBe(404);
  });

  it('needs the CSRF token to change a setting', async () => {
    const res = await request(app).put('/api/v1/platform/admin/settings').set('Host', HOST).set('Cookie', COOKIE).send({ name: 'A', value: 'b' });
    expect(res.status).toBe(403);
  });
});
