import { forbidden } from '../errors.js';

export const SESSION_COOKIE = 'ciibo_session';

export function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

// No Domain attribute, so the cookie stays on the exact host. Root-domain tenants also bind it to /{tenant}/.
export function cookieOptions(ctx, config, expiresAt) {
  return {
    httpOnly: true,
    secure: !config.isDev,
    sameSite: 'lax',
    path: `${ctx.basePath}/`,
    expires: expiresAt,
  };
}

export function setSessionCookie(res, ctx, config, { token, expiresAt }) {
  res.cookie(SESSION_COOKIE, token, cookieOptions(ctx, config, expiresAt));
}

export function clearSessionCookie(res, ctx, config) {
  const { expires, ...options } = cookieOptions(ctx, config);
  res.clearCookie(SESSION_COOKIE, options);
}

// Whether a user may act in the scope of the current request.
export function userFitsScope(user, ctx) {
  if (user.Status !== 'Active') return 'no';
  if (ctx.scope === 'Root') return user.Scope === 'Root' ? 'yes' : 'no';
  if (ctx.scope !== 'Tenant' || user.Scope !== 'ApplicationTenant' || user.ApplicationId !== ctx.application.Id) return 'no';
  return user.TenantId === ctx.tenant.Id ? 'yes' : 'mismatch';
}

// Resolves the session cookie to a user and checks the user belongs to this host's scope.
export function sessionMiddleware({ services }) {
  return async function loadSession(req, res, next) {
    req.session = null;
    req.user = null;
    const token = readCookie(req, SESSION_COOKIE);
    if (!token || req.ctx.scope === 'Application') return next();
    const session = await services.sessions.find(token);
    if (!session) return next();
    const user = await services.users.getById(session.UserId);
    if (!user) return next();
    const fit = userFitsScope(user, req.ctx);
    if (fit === 'mismatch') throw forbidden('This session belongs to a different company.', 'TenantMismatch');
    if (fit === 'no') return next();
    req.session = { ...session, token };
    req.user = await services.users.principal(user);
    next();
  };
}
