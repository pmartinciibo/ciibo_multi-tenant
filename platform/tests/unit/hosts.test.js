import { describe, expect, it } from 'vitest';
import { classifyHost, isValidTenantSlug, normalizeHost, splitTenantPath, tenantUrl } from '../../src/routing/hosts.js';

const crewline = { Id: 1, DefaultUrl: 'crewline.ciibo.com', SecondaryUrl: 'crewline.tech', Status: 'Enabled' };
const apps = [crewline];

describe('normalizeHost', () => {
  it('lowercases and drops the port', () => {
    expect(normalizeHost('CIIBO.com:443', false)).toBe('ciibo.com');
  });
  it('drops .localhost only in Development', () => {
    expect(normalizeHost('crewline.ciibo.com.localhost:3000', true)).toBe('crewline.ciibo.com');
    expect(normalizeHost('crewline.ciibo.com.localhost:3000', false)).toBe('crewline.ciibo.com.localhost');
  });
  it('rejects a missing host', () => {
    expect(normalizeHost(undefined, true)).toBeNull();
    expect(normalizeHost('  ', true)).toBeNull();
  });
});

describe('classifyHost', () => {
  it('finds the root domain, with or without www', () => {
    expect(classifyHost('ciibo.com', 'ciibo.com', apps)).toEqual({ scope: 'Root' });
    expect(classifyHost('www.ciibo.com', 'ciibo.com', apps)).toEqual({ scope: 'Root' });
  });
  it('finds an application on its default URL with the tenant in the path', () => {
    expect(classifyHost('crewline.ciibo.com', 'ciibo.com', apps)).toEqual({ scope: 'Application', application: crewline, tenantInPath: true });
  });
  it('finds an application on its secondary URL with tenants as subdomains', () => {
    expect(classifyHost('crewline.tech', 'ciibo.com', apps)).toEqual({ scope: 'Application', application: crewline, tenantInPath: false });
    expect(classifyHost('acme.crewline.tech', 'ciibo.com', apps)).toEqual({ scope: 'Tenant', application: crewline, tenantSlug: 'acme' });
  });
  it('does not treat subdomains of the root-domain app host as tenants', () => {
    expect(classifyHost('acme.crewline.ciibo.com', 'ciibo.com', apps)).toBeNull();
  });
  it('returns null for unknown hosts', () => {
    expect(classifyHost('example.com', 'ciibo.com', apps)).toBeNull();
    expect(classifyHost('a.b.crewline.tech', 'ciibo.com', apps)).toBeNull();
  });
});

describe('tenant slugs and paths', () => {
  it('rejects reserved and application top-level paths', () => {
    for (const slug of ['api', 'apps', 'static', 'invite']) expect(isValidTenantSlug(slug)).toBe(false);
    expect(isValidTenantSlug('reports', ['reports'])).toBe(false);
    expect(isValidTenantSlug('acme-roofing')).toBe(true);
    expect(isValidTenantSlug('-bad')).toBe(false);
  });
  it('splits the tenant from the path', () => {
    expect(splitTenantPath('/acme/entry')).toEqual({ tenantSlug: 'acme', rest: '/entry', basePath: '/acme' });
    expect(splitTenantPath('/acme')).toEqual({ tenantSlug: 'acme', rest: '', basePath: '/acme' });
    expect(splitTenantPath('/static/platform.css')).toBeNull();
    expect(splitTenantPath('/')).toBeNull();
  });
});

describe('tenantUrl', () => {
  it('uses a path on the root domain and a subdomain elsewhere', () => {
    const tenant = { Slug: 'acme' };
    expect(tenantUrl({ application: crewline, tenant, rootDomain: 'ciibo.com', isDev: false })).toBe('https://crewline.ciibo.com/acme');
    const other = { DefaultUrl: 'crewline.tech' };
    expect(tenantUrl({ application: other, tenant, rootDomain: 'ciibo.com', isDev: false })).toBe('https://acme.crewline.tech');
  });
  it('points back at .localhost and the request port in Development', () => {
    expect(tenantUrl({ application: crewline, tenant: { Slug: 'acme' }, rootDomain: 'ciibo.com', isDev: true, requestHost: 'crewline.ciibo.com.localhost:3000' }))
      .toBe('http://crewline.ciibo.com.localhost:3000/acme');
  });
});
