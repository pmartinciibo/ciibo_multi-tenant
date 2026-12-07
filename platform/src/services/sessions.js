import { hmac, randomToken, sha256 } from '../security.js';

const TOUCH_INTERVAL_MS = 15 * 60_000;

// Server-side sessions. The cookie carries a random token; the table stores only its hash.
export function createSessionService({ db, clock, config }) {
  const idleMs = config.limits.sessionIdleDays * 24 * 3_600_000;

  async function create(userId, { ipAddress, userAgent } = {}) {
    const token = randomToken();
    const expiresAt = new Date(clock.now().getTime() + idleMs);
    await db.query(
      'INSERT INTO platform_Sessions (UserId, TokenHash, ExpiresAt, IpAddress, UserAgent) VALUES (?, ?, ?, ?, ?)',
      [userId, sha256(token), expiresAt, ipAddress || null, (userAgent || '').slice(0, 500) || null],
    );
    return { token, expiresAt };
  }

  // Returns the live session for a token and slides its expiry forward, or null.
  async function find(token) {
    if (!token) return null;
    const [rows] = await db.query('SELECT * FROM platform_Sessions WHERE TokenHash = ?', [sha256(token)]);
    const session = rows[0];
    if (!session) return null;
    const nowMs = clock.now().getTime();
    if (new Date(session.ExpiresAt).getTime() <= nowMs) {
      await db.query('DELETE FROM platform_Sessions WHERE Id = ?', [session.Id]);
      return null;
    }
    const newExpiry = nowMs + idleMs;
    if (newExpiry - new Date(session.ExpiresAt).getTime() > TOUCH_INTERVAL_MS) {
      await db.query('UPDATE platform_Sessions SET ExpiresAt = ? WHERE Id = ?', [new Date(newExpiry), session.Id]);
      session.ExpiresAt = new Date(newExpiry);
    }
    return session;
  }

  async function destroy(token) {
    if (token) await db.query('DELETE FROM platform_Sessions WHERE TokenHash = ?', [sha256(token)]);
  }

  // The CSRF token is derived from the session token, so it needs no storage.
  function csrfToken(token) {
    return hmac(config.sessionSecret, `csrf:${token}`);
  }

  return { create, find, destroy, csrfToken };
}
