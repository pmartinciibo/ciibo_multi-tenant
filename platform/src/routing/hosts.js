// Pure host and path rules. No I/O, so they are unit tested directly.

export const RESERVED_TENANT_SLUGS = Object.freeze(['api', 'apps', 'static', 'invite', '_storage']);
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug);
}

export function isValidTenantSlug(slug, appTopLevelPaths = []) {
  return isValidSlug(slug) && !RESERVED_TENANT_SLUGS.includes(slug) && !appTopLevelPaths.includes(slug);
}

// Lowercases, drops the port, and in Development drops a trailing ".localhost".
export function normalizeHost(rawHost, isDev) {
  if (typeof rawHost !== 'string') return null;
  let host = rawHost.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (isDev && host.endsWith('.localhost')) host = host.slice(0, -'.localhost'.length);
  return host || null;
}

export function isUnderDomain(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

// Maps a host to Root, Application or Tenant scope. Returns null for an unknown host.
// Hosts under the root domain carry the tenant in the path; secondary domains carry it as a subdomain.
export function classifyHost(host, rootDomain, applications) {
  if (!host) return null;
  if (host === rootDomain || host === `www.${rootDomain}`) return { scope: 'Root' };

  for (const application of applications) {
    if (host === application.DefaultUrl || (application.SecondaryUrl && host === application.SecondaryUrl)) {
      return { scope: 'Application', application, tenantInPath: isUnderDomain(host, rootDomain) };
    }
  }

  for (const application of applications) {
    for (const base of [application.SecondaryUrl, application.DefaultUrl]) {
      if (!base || isUnderDomain(base, rootDomain) || !host.endsWith(`.${base}`)) continue;
      const sub = host.slice(0, -(base.length + 1));
      if (isValidSlug(sub)) return { scope: 'Tenant', application, tenantSlug: sub };
    }
  }
  return null;
}

// On a root-domain application host, the first path segment names the tenant unless it is reserved.
export function splitTenantPath(pathname, appTopLevelPaths = []) {
  const match = /^\/([^/]+)(\/.*)?$/.exec(pathname || '');
  if (!match) return null;
  let segment;
  try {
    segment = decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return null;
  }
  if (!isValidTenantSlug(segment, appTopLevelPaths)) return null;
  return { tenantSlug: segment, rest: match[2] || '', basePath: `/${segment}` };
}

// The public address of a tenant, used for links in invitations.
// In Development the link points back at the .localhost address and port of the incoming request.
export function tenantUrl({ application, tenant, rootDomain, isDev, requestHost }) {
  const underRoot = isUnderDomain(application.DefaultUrl, rootDomain);
  let host = underRoot ? application.DefaultUrl : `${tenant.Slug}.${application.DefaultUrl}`;
  let scheme = 'https';
  if (isDev) {
    const port = /:(\d+)$/.exec(requestHost || '')?.[1];
    host = `${host}.localhost${port ? `:${port}` : ''}`;
    scheme = 'http';
  }
  return `${scheme}://${host}${underRoot ? `/${tenant.Slug}` : ''}`;
}
