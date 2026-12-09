// Routing through the real Express app, with a stub registry and services: no database needed.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createSilentLogger } from '../../src/logger.js';

const crewline = { Id: 1, Name: 'Crewline', DefaultUrl: 'crewline.ciibo.com', SecondaryUrl: 'crewline.tech', Status: 'Enabled', FolderIdentifier: 'crewline' };
const tenants = {
  acme: { Id: 10, ApplicationId: 1, Name: 'Acme', Slug: 'acme', Status: 'Enabled', LogoKey: null },
  late: { Id: 11, ApplicationId: 1, Name: 'Late Payer', Slug: 'late', Status: 'Suspended', LogoKey: null },
};

const registry = {
  listApplications: async () => [crewline],
  findTenant: async (applicationId, slug) => tenants[slug] || null,
  appModule: async () => ({ topLevelPaths: () => [] }),
};
const services = { storage: { isLocal: false }, sessions: { csrfToken: () => 'x' } };
const config = loadConfig({ ENVIRONMENT: 'Development', ROOT_DOMAIN: 'ciibo.com' });
const app = createApp({ config, services, registry, logger: createSilentLogger() });

const get = (host, path) => request(app).get(path).set('Host', host);
const bootstrapOf = (html) => JSON.parse(/<script id="ciibo-bootstrap" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);

describe('host routing in Development', () => {
  it('serves the root sign-in page on ciibo.com.localhost', async () => {
    const res = await get('ciibo.com.localhost:3000', '/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('data-page="login"');
    expect(bootstrapOf(res.text)).toMatchObject({ scope: 'Root', basePath: '' });
  });

  it('puts the Ciibo Platform mark on every page, linking to the dashboard under the base path', async () => {
    expect((await get('ciibo.com.localhost:3000', '/')).text).toMatch(/<a class="platform-brand" href="\/"[^>]*>[\s\S]*Ciibo <strong>Platform<\/strong>/);
    expect((await get('crewline.ciibo.com.localhost:3000', '/acme/')).text).toContain('<a class="platform-brand" href="/acme/"');
  });

  it('answers unknown hosts with 404 and a request ID', async () => {
    const res = await get('example.com', '/');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'UnknownHost', requestId: expect.any(String) });
    expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
  });

  it('shows the application landing page without a tenant', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Open the link your company gave you');
  });

  it('redirects /tenant to /tenant/ on the root-domain app host', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/acme?x=1');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/acme/?x=1');
  });

  it('strips the tenant path and passes the base path to pages', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/acme/');
    expect(res.status).toBe(200);
    expect(bootstrapOf(res.text)).toMatchObject({ scope: 'Tenant', basePath: '/acme', page: 'login' });
  });

  it('serves tenants as subdomains of the secondary domain', async () => {
    const res = await get('acme.crewline.tech.localhost:3000', '/');
    expect(res.status).toBe(200);
    expect(bootstrapOf(res.text)).toMatchObject({ scope: 'Tenant', basePath: '' });
  });

  it('sends signed-out users on other paths to sign in, with the page to return to', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/acme/entry?from=2026-01-05');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/acme/?returnUrl=${encodeURIComponent('/acme/entry?from=2026-01-05')}`);
  });

  it('answers 404 for an unknown tenant', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/nobody/');
    expect(res.status).toBe(404);
  });

  it('answers 403 with the payment message for a suspended tenant', async () => {
    const res = await request(app).get('/late/').set('Host', 'crewline.ciibo.com.localhost:3000').set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('TenantSuspended');
    expect(res.body.error.message).toContain('payments@ciibo.com');
  });
});

describe('application API dispatch', () => {
  it('requires a signed-in user', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/acme/api/v1/crewline/dashboard');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('Unauthorized');
  });

  it('rejects unknown API versions', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/acme/api/v9/crewline/dashboard');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('UnknownApiVersion');
  });

  it('does not serve application APIs outside a tenant', async () => {
    const res = await get('crewline.ciibo.com.localhost:3000', '/api/v1/crewline/dashboard');
    expect(res.status).toBe(404);
  });

  it('rejects login outside the root or a tenant', async () => {
    const res = await request(app).post('/api/v1/platform/auth/start').set('Host', 'crewline.tech.localhost:3000').send({ identifier: 'a@b.co' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('NoLoginScope');
  });

  it('reports invalid JSON as 400', async () => {
    const res = await request(app)
      .post('/api/v1/platform/auth/start')
      .set('Host', 'ciibo.com.localhost:3000')
      .set('Content-Type', 'application/json')
      .send('{"identifier":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('InvalidJson');
  });
});
