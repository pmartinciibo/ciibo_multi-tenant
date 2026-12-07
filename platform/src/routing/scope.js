import { AppError, badRequest, notFound, SUSPENDED_MESSAGE } from '../errors.js';
import { classifyHost, normalizeHost, splitTenantPath } from './hosts.js';

function queryString(url) {
  const index = url.indexOf('?');
  return index === -1 ? '' : url.slice(index);
}

// Resolves the request's scope (Root, Application or Tenant) before any page or API runs,
// strips /{tenant} from root-domain tenant paths, and stores the result on req.ctx.
export function scopeMiddleware({ config, registry }) {
  return async function resolveScope(req, res, next) {
    const host = normalizeHost(req.headers.host, config.isDev);
    if (!host) throw badRequest('A Host header is required.', 'MissingHost');

    const applications = await registry.listApplications();
    const hit = classifyHost(host, config.rootDomain, applications);
    if (!hit) throw notFound('This address is not served here.', 'UnknownHost');

    const ctx = {
      host,
      requestHost: req.headers.host,
      scope: hit.scope,
      application: hit.application || null,
      tenant: null,
      basePath: '',
      apiVersion: null,
    };
    req.ctx = ctx;

    if (!hit.application) return next();
    if (hit.application.Status !== 'Enabled') {
      throw new AppError(400, 'ApplicationDisabled', 'This application is not available.');
    }

    let tenantSlug = hit.tenantSlug || null;
    if (hit.scope === 'Application' && hit.tenantInPath) {
      const module = await registry.appModule(hit.application);
      const split = splitTenantPath(req.path, module.topLevelPaths());
      if (split) {
        tenantSlug = split.tenantSlug;
        ctx.basePath = split.basePath;
        if (!split.rest) {
          // The session cookie is bound to /{tenant}/, so the bare path redirects to it.
          return res.redirect(302, `${split.basePath}/${queryString(req.originalUrl)}`);
        }
        req.url = split.rest + queryString(req.url);
      }
    }

    if (tenantSlug) {
      const tenant = await registry.findTenant(hit.application.Id, tenantSlug);
      if (!tenant) throw notFound('This company was not found.', 'UnknownTenant');
      if (tenant.Status === 'Disabled') throw new AppError(400, 'TenantDisabled', 'This company is not available.');
      if (tenant.Status === 'Suspended') throw new AppError(403, 'TenantSuspended', SUSPENDED_MESSAGE);
      ctx.scope = 'Tenant';
      ctx.tenant = tenant;
    }
    next();
  };
}
