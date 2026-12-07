// Admin root-user editing, with stub services: no database.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createSilentLogger } from '../../src/logger.js';

const HOST = 'ciibo.com.localhost:3000';
const COOKIE = 'ciibo_session=root-token';
const CSRF = 'csrf-for-root';

const users = {
  1: { Id: 1, Scope: 'Root', Status: 'Active', EmailAddress: 'root@example.com' },
  2: { Id: 2, Scope: 'Root', Status: 'Active', EmailAddress: 'other@example.com' },
};

let updates;
let audits;

const services = {
  storage: { isLocal: false },
  sessions: { find: async (token) => (token === 'root-token' ? { UserId: 1 } : null), csrfToken: () => CSRF },
  users: {
    getById: async (id) => users[id] || null,
    principal: async (user) => ({ id: user.Id, isRoot: true, rights: 0 }),
    updateRootUser: async (change) => updates.push(change),
  },
  audit: { record: async (entry) => audits.push(entry) },
};
const registry = { listApplications: async () => [], findTenant: async () => null, appModule: async () => ({ topLevelPaths: () => [] }) };
const app = createApp({ config: loadConfig({ ENVIRONMENT: 'Development', ROOT_DOMAIN: 'ciibo.com' }), services, registry, logger: createSilentLogger() });

const put = (id, body) =>
  request(app).put(`/api/v1/platform/admin/root-users/${id}`).set('Host', HOST).set('Cookie', COOKIE).set('X-CSRF-Token', CSRF).send(body);

beforeEach(() => {
  updates = [];
  audits = [];
});

describe('admin root users', () => {
  it('edits another root user’s email and mobile', async () => {
    await put(2, { email: 'new@example.com', phone: '+15555550100' }).expect(200);
    expect(updates).toEqual([{ userId: 2, status: undefined, email: 'new@example.com', phone: '+15555550100' }]);
    expect(audits).toMatchObject([{ action: 'Update', entityName: 'RootUser', entityId: 2 }]);
  });

  it('lets a root user edit their own contact details', async () => {
    await put(1, { phone: '+15555550101' }).expect(200);
    expect(updates).toEqual([{ userId: 1, status: undefined, email: undefined, phone: '+15555550101' }]);
  });

  it('still refuses a change to your own status', async () => {
    const res = await put(1, { status: 'Disabled' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('SelfChange');
    expect(updates).toEqual([]);
  });

  it('still changes another root user’s status', async () => {
    await put(2, { status: 'Disabled' }).expect(200);
    expect(updates).toEqual([{ userId: 2, status: 'Disabled', email: undefined, phone: undefined }]);
  });
});
