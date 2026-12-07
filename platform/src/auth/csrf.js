import { forbidden } from '../errors.js';
import { safeEqual } from '../security.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-csrf-token';

// Every state-changing request with a session must carry the session's CSRF token in a header.
export function csrfMiddleware({ services }) {
  return function checkCsrf(req, res, next) {
    if (SAFE_METHODS.has(req.method) || !req.session) return next();
    const sent = req.get(CSRF_HEADER);
    if (!sent || !safeEqual(sent, services.sessions.csrfToken(req.session.token))) {
      throw forbidden('The security token is missing or out of date. Reload the page and try again.', 'CsrfFailed');
    }
    next();
  };
}
