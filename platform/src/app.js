import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT_DIR } from './config.js';
import { AppError, errorBody, notFound, toAppError, unauthorized } from './errors.js';
import { adminRouter } from './admin/routes.js';
import { appFolderPath } from './apps/registry.js';
import { authRouter } from './auth/routes.js';
import { csrfMiddleware } from './auth/csrf.js';
import { sessionMiddleware } from './auth/session.js';
import { appRequestContext, pageHandler } from './pages/handler.js';
import { messagePage, renderShell } from './pages/render.js';
import { scopeMiddleware } from './routing/scope.js';
import { usersRouter } from './users/routes.js';

const SUPPORTED_API_VERSIONS = ['v1'];

function wantsJson(req) {
  return req.originalUrl.includes('/api/') || (req.accepts(['html', 'json']) === 'json');
}

function staticForApps() {
  const handlers = new Map();
  return (req, res, next) => {
    const folder = appFolderPath(req.params.folder);
    if (!folder) return next(notFound());
    if (!handlers.has(folder)) handlers.set(folder, express.static(path.join(folder, 'static'), { index: false, fallthrough: false }));
    return handlers.get(folder)(req, res, next);
  };
}

export function createApp({ config, services, registry, logger }) {
  const app = express();
  app.disable('x-powered-by');
  // In production IIS sits in front on the same machine; only its forwarded headers are trusted.
  app.set('trust proxy', config.isDev ? false : 'loopback');

  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.set('X-Request-Id', req.id);
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      logger.info('Request', {
        requestId: req.id,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        ms: Number(process.hrtime.bigint() - started) / 1e6,
        scope: req.ctx?.scope,
        ApplicationId: req.ctx?.application?.Id ?? null,
        TenantId: req.ctx?.tenant?.Id ?? null,
        UserId: req.user?.id ?? null,
      });
    });
    next();
  });

  app.use(scopeMiddleware({ config, registry }));

  app.use('/static', express.static(path.join(ROOT_DIR, 'platform', 'static'), { index: false, fallthrough: false }));
  app.use('/apps/:folder', staticForApps());
  if (services.storage.isLocal) {
    // Stands in for presigned S3 URLs when files are stored on local disk.
    app.get(/^\/_storage\/(.+)$/, async (req, res) => {
      const key = req.params[0];
      if (!key.startsWith('platform/logos/')) throw notFound();
      res.type('png');
      (await services.storage.readAny(key)).pipe(res);
    });
  }

  app.use(express.json({ limit: config.limits.maxRequestBytes }));
  app.use(sessionMiddleware({ services }));
  app.use(csrfMiddleware({ services }));

  app.use('/api/v1/platform/auth', authRouter({ config, services, logger }));
  app.use('/api/v1/platform/admin', adminRouter({ config, services, registry }));
  app.use('/api/v1/platform/users', usersRouter({ config, services }));

  // Application APIs: /api/{version}/{FolderIdentifier}/. The platform decodes the version and
  // runs the same session and scope checks before the application's router sees the request.
  const appRouters = new Map();
  app.use('/api/:version/:folder', async (req, res, next) => {
    const { version, folder } = req.params;
    if (folder === 'platform') return next();
    if (!SUPPORTED_API_VERSIONS.includes(version)) throw notFound('Unknown API version.', 'UnknownApiVersion');
    const application = req.ctx.application;
    if (!application || application.FolderIdentifier !== folder) throw notFound();
    if (req.ctx.scope !== 'Tenant') throw notFound();
    if (!req.user) throw unauthorized();
    req.ctx.apiVersion = version;
    req.appCtx = appRequestContext(req);
    const module = await registry.appModule(application);
    const key = `${folder}:${version}`;
    if (!appRouters.has(key)) appRouters.set(key, module.createRouter(version));
    return appRouters.get(key)(req, res, next);
  });

  app.use(pageHandler({ config, services, registry }));

  app.use((req, res, next) => next(notFound('Page not found.')));

  // One global error handler: known errors keep their status and message; unknown errors become 500.
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const appError = toAppError(error);
    if (!(error instanceof AppError) && appError.status >= 500) {
      logger.error('Unhandled error', { requestId: req.id, error, path: req.originalUrl });
    }
    if (res.headersSent) return res.end();
    res.status(appError.status);
    if (wantsJson(req) || !req.ctx) return res.json(errorBody(appError, req.id));
    const headings = { 400: 'This page is not available', 403: 'Access denied', 404: 'Not found', 500: 'Server error' };
    const message = appError.status >= 500 ? `${appError.message} Request ID: ${req.id}` : appError.message;
    res.type('html').send(renderShell({ ctx: req.ctx, user: req.user, title: headings[appError.status] || 'Error', body: messagePage(headings[appError.status] || 'Something went wrong', message) }));
  });

  return app;
}
