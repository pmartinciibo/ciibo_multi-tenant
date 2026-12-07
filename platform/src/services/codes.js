import { hmac, safeEqual, sixDigitCode } from '../security.js';

const MAX_ATTEMPTS_PER_CODE = 5;

// One-time login codes. Only an HMAC of each code is stored.
export function createCodeService({ db, clock, config }) {
  const hashCode = (userId, code) => hmac(config.sessionSecret, `otp:${userId}:${code}`);

  // Seconds until another code may be sent to this user, or 0.
  async function secondsUntilResend(userId) {
    const [rows] = await db.query(
      'SELECT CreatedAt FROM platform_OneTimeCodes WHERE UserId = ? ORDER BY Id DESC LIMIT 1',
      [userId],
    );
    if (!rows[0]) return 0;
    const elapsed = (clock.now().getTime() - new Date(rows[0].CreatedAt).getTime()) / 1000;
    return Math.max(0, Math.ceil(config.limits.codeResendSeconds - elapsed));
  }

  async function issue(userId, channel) {
    const code = sixDigitCode();
    const nowDate = clock.now();
    await db.query('UPDATE platform_OneTimeCodes SET ConsumedAt = ? WHERE UserId = ? AND ConsumedAt IS NULL', [nowDate, userId]);
    await db.query(
      'INSERT INTO platform_OneTimeCodes (UserId, Channel, CodeHash, ExpiresAt, CreatedAt) VALUES (?, ?, ?, ?, ?)',
      [userId, channel, hashCode(userId, code), new Date(nowDate.getTime() + config.limits.codeTtlMinutes * 60_000), nowDate],
    );
    return code;
  }

  // Checks a submitted code against the user's live code. A code dies after five wrong tries.
  async function verify(userId, code) {
    const nowDate = clock.now();
    const [rows] = await db.query(
      `SELECT * FROM platform_OneTimeCodes WHERE UserId = ? AND ConsumedAt IS NULL AND ExpiresAt > ?
       ORDER BY Id DESC LIMIT 1`,
      [userId, nowDate],
    );
    const record = rows[0];
    if (!record) return false;
    if (safeEqual(record.CodeHash, hashCode(userId, String(code).trim()))) {
      await db.query('UPDATE platform_OneTimeCodes SET ConsumedAt = ? WHERE Id = ?', [nowDate, record.Id]);
      return true;
    }
    const attempts = record.AttemptCount + 1;
    await db.query('UPDATE platform_OneTimeCodes SET AttemptCount = ?, ConsumedAt = ? WHERE Id = ?', [
      attempts,
      attempts >= MAX_ATTEMPTS_PER_CODE ? nowDate : null,
      record.Id,
    ]);
    return false;
  }

  return { issue, verify, secondsUntilResend };
}
