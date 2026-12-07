// Login, lockout and invitations against a real MySQL database.
// Runs only when TEST_DB_NAME is set; the database is dropped and recreated each run.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupDatabase } from '../../../db/setup.js';
import { createApp } from '../../src/app.js';
import { Registry } from '../../src/apps/registry.js';
import { loadConfig } from '../../src/config.js';
import { createPool } from '../../src/db.js';
import { createSilentLogger } from '../../src/logger.js';
import { createAppServicesFactory, createServices } from '../../src/services/index.js';

const testDb = process.env.TEST_DB_NAME;
const ROOT_EMAIL = 'root@example.com';
const ROOT_HOST = 'ciibo.com.localhost:3000';
const TENANT_HOST = 'crewline.ciibo.com.localhost:3000';

describe.skipIf(!testDb)('auth against MySQL', () => {
  let db;
  let app;
  let services;
  // A clock the test can move forward, so resend waits and lockouts need no sleeping.
  let now = new Date();
  const clock = { now: () => new Date(now) };

  const makeApp = (environment) => {
    const config = loadConfig({ ...process.env, ENVIRONMENT: environment, SESSION_SECRET: 'test-secret', MESSAGE_DELIVERY: 'Log', ROOT_DOMAIN: 'ciibo.com', DB_NAME: testDb, STORAGE_LOCAL_DIR: 'storage-test' });
    const logger = createSilentLogger();
    return { config, logger };
  };

  beforeAll(async () => {
    const { config, logger } = makeApp('Staging');
    await setupDatabase({ db: config.db, rootAdminEmail: ROOT_EMAIL, recreate: true });
    db = createPool(config.db);
    services = await createServices({ config, db, logger, clock });
    const registry = new Registry({ db, logger, createAppServices: createAppServicesFactory({ config, services, logger }) });
    app = createApp({ config, services, registry, logger });
  });

  afterAll(async () => {
    await db?.end();
  });

  const latestCode = async (recipient) => {
    const [rows] = await db.query('SELECT Body FROM platform_Messages WHERE Recipient = ? ORDER BY Id DESC LIMIT 1', [recipient]);
    return /(\d{6})/.exec(rows[0].Body)[1];
  };
  const cookieOf = (res) => res.headers['set-cookie']?.find((c) => c.startsWith('ciibo_session='))?.split(';')[0];
  const post = (host, path, body, cookie, csrf) => {
    const req = request(app).post(path).set('Host', host).send(body);
    if (cookie) req.set('Cookie', cookie);
    if (csrf) req.set('X-CSRF-Token', csrf);
    return req;
  };

  it('signs a root user in with an emailed code', async () => {
    const start = await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: ROOT_EMAIL });
    expect(start.status).toBe(200);
    expect(start.body).toEqual({ codeSent: true, channel: 'Email' });

    const verify = await post(ROOT_HOST, '/api/v1/platform/auth/verify', { identifier: ROOT_EMAIL, code: await latestCode(ROOT_EMAIL) });
    expect(verify.status).toBe(200);
    const cookie = cookieOf(verify);
    expect(cookie).toBeTruthy();

    const me = await request(app).get('/api/v1/platform/auth/me').set('Host', ROOT_HOST).set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email: ROOT_EMAIL, isRoot: true });
  });

  it('answers the same for unknown addresses', async () => {
    const res = await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: 'nobody@example.com' });
    expect(res.body).toEqual({ codeSent: true, channel: 'Email' });
  });

  it('limits code requests to one every two minutes', async () => {
    const res = await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: ROOT_EMAIL });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('CodeRateLimited');
    now = new Date(now.getTime() + 121_000);
    expect((await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: ROOT_EMAIL })).status).toBe(200);
  });

  it('locks the account for 30 minutes after 5 failed codes', async () => {
    const code = await latestCode(ROOT_EMAIL);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) {
      expect((await post(ROOT_HOST, '/api/v1/platform/auth/verify', { identifier: ROOT_EMAIL, code: wrong })).status).toBe(401);
    }
    const fifth = await post(ROOT_HOST, '/api/v1/platform/auth/verify', { identifier: ROOT_EMAIL, code: wrong });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('AccountLocked');
    // Even the right code is refused while locked.
    expect((await post(ROOT_HOST, '/api/v1/platform/auth/verify', { identifier: ROOT_EMAIL, code })).status).toBe(429);
    now = new Date(now.getTime() + 31 * 60_000);
  });

  it('rejects state changes without the CSRF token', async () => {
    await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: ROOT_EMAIL });
    const verify = await post(ROOT_HOST, '/api/v1/platform/auth/verify', { identifier: ROOT_EMAIL, code: await latestCode(ROOT_EMAIL) });
    expect(verify.status).toBe(200);
    const cookie = cookieOf(verify);
    const blocked = await post(ROOT_HOST, '/api/v1/platform/auth/logout', {}, cookie);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CsrfFailed');
    const ok = await post(ROOT_HOST, '/api/v1/platform/auth/logout', {}, cookie, verify.body.csrfToken);
    expect(ok.status).toBe(200);
  });

  it('signs a tenant user in through a single-use invitation', async () => {
    const [[tenant]] = await db.query("SELECT * FROM platform_Tenants WHERE Slug = 'ciibo-contracting'");
    const [[application]] = await db.query('SELECT * FROM platform_Applications WHERE Id = ?', [tenant.ApplicationId]);
    const [[foremanRole]] = await db.query("SELECT Id FROM platform_Roles WHERE ApplicationId = ? AND Name = 'Foreman'", [application.Id]);
    const created = await services.users.createTenantUser({ application, tenant, email: 'foreman@example.com', phone: null, roleIds: [foremanRole.Id], invite: true });
    expect(created.token).toBeTruthy();

    const first = await request(app).get(`/${tenant.Slug}/invite/${created.token}`).set('Host', TENANT_HOST);
    expect(first.status).toBe(302);
    expect(first.headers.location).toBe(`/${tenant.Slug}/`);
    expect(first.headers['set-cookie'].join(';')).toContain(`Path=/${tenant.Slug}/`);

    const again = await request(app).get(`/${tenant.Slug}/invite/${created.token}`).set('Host', TENANT_HOST);
    expect(again.status).toBe(400);
  });

  it('keeps a tenant session out of the root site', async () => {
    const res = await post(ROOT_HOST, '/api/v1/platform/auth/start', { identifier: 'foreman@example.com' });
    expect(res.body).toEqual({ codeSent: true, channel: 'Email' });
    const [[{ count }]] = await db.query("SELECT COUNT(*) AS count FROM platform_Messages WHERE Recipient = 'foreman@example.com'");
    expect(count).toBe(0);
  });
});
