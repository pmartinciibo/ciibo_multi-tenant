import { forbidden } from '../errors.js';
import { hasRight, Rights } from '../rights.js';
import { setSessionCookie } from '../auth/session.js';
import { messagePage, parentPath, renderShell } from './render.js';

const PLATFORM_BUNDLE = ['/static/build/main.js'];
const PLATFORM_STYLES = [];

// The root admin's pages, a URL hierarchy under the dashboard:
//   /settings, /root-users, /applications
//   /applications/:a/settings | /roles | /tenants   (an application has no page of its own)
//   /applications/:a/tenants/:t[/settings | /users]
//   /applications/:a/tenants/:t/users/:u[/settings]
// The bundle routes by path; pages replace the generic title with the record's name once it loads.
const APP = '/applications/\\d+';
const TENANT = `${APP}/tenants/\\d+`;
const USER = `${TENANT}/users/\\d+`;
const ADMIN_PAGES = [
  ['/', 'Administration'],
  ['/settings', 'Settings'],
  ['/root-users', 'Root users'],
  ['/applications', 'Applications'],
  [`${APP}/settings`, 'Settings'],
  [`${APP}/roles`, 'Roles'],
  [`${APP}/tenants`, 'Tenants'],
  [TENANT, 'Tenant'],
  [`${TENANT}/settings`, 'Settings'],
  [`${TENANT}/users`, 'Users'],
  [USER, 'User'],
  [`${USER}/settings`, 'Settings'],
].map(([path, title]) => [new RegExp(`^${path}/?$`), title]);
export const adminTitle = (path) => ADMIN_PAGES.find(([pattern]) => pattern.test(path))?.[1] || null;

// Where an admin page's Back button goes when the tab has no trail of pages to return through (opened
// directly): the admin page one step up. With a trail, static/shell.js sends Back to the page you came from.
export const adminBackTo = (path) => parentPath(path, (parent) => adminTitle(parent) !== null);

async function tenantLogoUrl(services, tenant) {
  if (!tenant?.LogoKey) return null;
  try {
    return await services.storage.platform.presign(tenant.LogoKey);
  } catch {
    return null;
  }
}

// The request context handed to applications.
export function appRequestContext(req) {
  return {
    host: req.ctx.host,
    basePath: req.ctx.basePath,
    application: req.ctx.application,
    tenant: req.ctx.tenant,
    user: req.user,
    path: req.path,
    query: req.query,
    method: req.method,
    apiVersion: req.ctx.apiVersion,
  };
}

// Serves every HTML page. Platform pages (login, admin, tenant users) use the platform bundle;
// application pages come from the application's App class and are wrapped in its template.
export function pageHandler({ config, services, registry }) {
  return async function servePage(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();
    const { ctx } = req;
    const csrfToken = req.session ? services.sessions.csrfToken(req.session.token) : null;
    const logoUrl = await tenantLogoUrl(services, ctx.tenant);
    const shell = (options) =>
      res.type('html').send(renderShell({ ctx, user: req.user, logoUrl, ...options, bootstrap: { csrfToken, user: req.user, ...options.bootstrap } }));

    // Invitation links: a single-use token that signs the user in.
    const invite = /^\/invite\/([A-Za-z0-9_-]{20,100})$/.exec(req.path);
    if (invite && ctx.scope === 'Tenant') {
      const user = await services.users.consumeInvitation(invite[1], ctx);
      if (!user) {
        return res.status(400).type('html').send(renderShell({
          ctx,
          user: null,
          logoUrl,
          title: 'Invitation',
          body: messagePage('This invitation cannot be used', 'It may have expired or already been used. Ask your administrator for a new one.'),
        }));
      }
      const session = await services.sessions.create(user.Id, { ipAddress: req.ip, userAgent: req.get('user-agent') });
      setSessionCookie(res, ctx, config, session);
      return res.redirect(302, `${ctx.basePath}/`);
    }

    if (ctx.scope === 'Application') {
      if (req.path !== '/') return next();
      return shell({
        title: ctx.application.Name,
        body: messagePage(ctx.application.Name, "Open the link your company gave you to sign in."),
      });
    }

    // Signed out: every page sends you to sign in, then back to where you were going.
    if (!req.user) {
      if (req.path !== '/') return res.redirect(302, `${ctx.basePath}/?returnUrl=${encodeURIComponent(req.originalUrl)}`);
      return shell({ title: 'Sign in', body: '<div id="root" data-page="login"></div>', bootstrap: { page: 'login' }, scripts: PLATFORM_BUNDLE, styles: PLATFORM_STYLES });
    }

    if (ctx.scope === 'Root') {
      const title = adminTitle(req.path);
      if (!title) return next();
      const backTo = adminBackTo(req.path);
      return shell({
        title,
        isHome: req.path === '/',
        backTo,
        backLabel: adminTitle(backTo),
        body: '<div id="root" data-page="admin"></div>',
        bootstrap: { page: 'admin' },
        scripts: PLATFORM_BUNDLE,
        styles: PLATFORM_STYLES,
      });
    }

    // Tenant scope. /users is the platform's tenant user management page.
    if (req.path === '/users') {
      if (!hasRight(req.user, Rights.ManageUsers)) throw forbidden();
      return shell({ title: 'Users', body: '<div id="root" data-page="users"></div>', bootstrap: { page: 'users' }, scripts: PLATFORM_BUNDLE, styles: PLATFORM_STYLES });
    }

    const module = await registry.appModule(ctx.application);
    const appCtx = appRequestContext(req);
    const page = await module.getPage(appCtx);
    if (!page) return next();
    if (page.forbidden) throw forbidden();
    const inner = `<div id="app" data-page="${page.mount}"></div>`;
    const backTo = parentPath(req.path);
    const backPage = backTo === '/' ? null : await module.getPage({ ...appCtx, path: backTo });
    return shell({
      title: req.path === '/' ? null : page.title,
      isHome: req.path === '/',
      backTo,
      backLabel: backPage?.title || null,
      body: module.template(appCtx, inner, page),
      bootstrap: { page: page.mount, props: page.props || {}, rights: req.user.rights },
      scripts: module.scripts(),
      styles: module.styles(),
    });
  };
}
