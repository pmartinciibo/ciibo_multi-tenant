import express from 'express';
import { z } from 'zod';
import { parseIdentifier } from '../contact.js';
import { badRequest, tooManyRequests, unauthorized } from '../errors.js';
import { validate } from '../validation.js';
import { clearSessionCookie, setSessionCookie, userFitsScope } from './session.js';

const startSchema = z.object({ identifier: z.string().min(3).max(255) });
const verifySchema = z.object({ identifier: z.string().min(3).max(255), code: z.string().regex(/^\d{6}$/, 'Enter the six-digit code.') });

function requireLoginScope(req) {
  if (req.ctx.scope !== 'Root' && req.ctx.scope !== 'Tenant') {
    throw badRequest("Sign in from your company's address.", 'NoLoginScope');
  }
}

function lockedError(user, now) {
  const minutes = Math.ceil((new Date(user.LockedUntil).getTime() - now.getTime()) / 60_000);
  return tooManyRequests(`Too many failed attempts. Try again in ${Math.max(1, minutes)} minutes.`, 'AccountLocked');
}

// Code login: submit an email address or phone number, then the six-digit code sent to it.
export function authRouter({ config, services, logger }) {
  const router = express.Router();

  async function startSession(req, res, user) {
    await services.users.recordSuccessfulLogin(user);
    const session = await services.sessions.create(user.Id, { ipAddress: req.ip, userAgent: req.get('user-agent') });
    setSessionCookie(res, req.ctx, config, session);
    return session;
  }

  router.post('/start', validate(startSchema), async (req, res) => {
    requireLoginScope(req);
    const identifier = parseIdentifier(req.valid.body.identifier);
    if (!identifier) throw badRequest('Enter a valid email address or phone number.', 'InvalidIdentifier');
    const user = await services.users.findByIdentifier(req.ctx, identifier);
    const usable = user && userFitsScope({ ...user, Status: user.Status === 'Invited' ? 'Active' : user.Status }, req.ctx) === 'yes';

    if (usable && services.users.isLocked(user)) throw lockedError(user, services.clock.now());

    // Development skips the code step: the address alone signs the user in.
    if (config.isDev) {
      if (!usable) throw unauthorized('No account matches that address here.', 'UnknownAccount');
      const session = await startSession(req, res, user);
      return res.json({ signedIn: true, csrfToken: services.sessions.csrfToken(session.token) });
    }

    if (usable) {
      const wait = await services.codes.secondsUntilResend(user.Id);
      if (wait > 0) throw tooManyRequests(`A code was sent recently. Wait ${wait} seconds before asking again.`, 'CodeRateLimited');
      const code = await services.codes.issue(user.Id, identifier.channel);
      await services.messages.enqueue({
        channel: identifier.channel,
        recipient: identifier.value,
        subject: 'Your Ciibo sign-in code',
        body: `Your Ciibo sign-in code is ${code}. It expires in ${config.limits.codeTtlMinutes} minutes.`,
      });
      logger.info('Login code issued', { userId: user.Id, channel: identifier.channel, requestId: req.id });
    }
    // The same answer whether or not the account exists.
    res.json({ codeSent: true, channel: identifier.channel });
  });

  router.post('/verify', validate(verifySchema), async (req, res) => {
    requireLoginScope(req);
    const identifier = parseIdentifier(req.valid.body.identifier);
    if (!identifier) throw badRequest('Enter a valid email address or phone number.', 'InvalidIdentifier');
    const user = await services.users.findByIdentifier(req.ctx, identifier);
    const usable = user && userFitsScope({ ...user, Status: user.Status === 'Invited' ? 'Active' : user.Status }, req.ctx) === 'yes';
    if (!usable) throw unauthorized('That code is not valid.', 'InvalidCode');
    if (services.users.isLocked(user)) throw lockedError(user, services.clock.now());

    const valid = await services.codes.verify(user.Id, req.valid.body.code);
    if (!valid) {
      const result = await services.users.recordFailedLogin(user);
      if (result.locked) throw tooManyRequests('Too many failed attempts. Try again in 30 minutes.', 'AccountLocked');
      throw unauthorized('That code is not valid.', 'InvalidCode');
    }
    const session = await startSession(req, res, user);
    logger.info('User signed in', { userId: user.Id, requestId: req.id });
    res.json({ signedIn: true, csrfToken: services.sessions.csrfToken(session.token) });
  });

  router.post('/logout', async (req, res) => {
    if (req.session) await services.sessions.destroy(req.session.token);
    clearSessionCookie(res, req.ctx, config);
    res.json({ signedOut: true });
  });

  router.get('/me', (req, res) => {
    if (!req.user) throw unauthorized();
    res.json({ user: req.user, csrfToken: services.sessions.csrfToken(req.session.token) });
  });

  return router;
}
