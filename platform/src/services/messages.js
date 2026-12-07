const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 30_000;
const BATCH_SIZE = 20;

// Callers enqueue a row in platform_Messages; the worker sends it.
export function createMessageService({ db, clock }) {
  async function enqueue({ channel, recipient, subject = null, body }) {
    const nowDate = clock.now();
    const [result] = await db.query(
      'INSERT INTO platform_Messages (Channel, Recipient, Subject, Body, CreatedAt, UpdatedAt) VALUES (?, ?, ?, ?, ?, ?)',
      [channel, recipient, subject, body, nowDate, nowDate],
    );
    return result.insertId;
  }

  return { enqueue };
}

// Sends queued messages. A failed send retries up to three times with backoff, then the row is marked Failed.
export function createMessageWorker({ db, clock, providers, logger, intervalMs = 5000 }) {
  let timer = null;
  let running = false;

  function backoffMs(attempts) {
    return BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1);
  }

  async function runOnce() {
    if (running) return 0;
    running = true;
    let processed = 0;
    try {
      const [rows] = await db.query(
        "SELECT * FROM platform_Messages WHERE Status = 'Queued' ORDER BY Id LIMIT ?",
        [BATCH_SIZE],
      );
      const nowMs = clock.now().getTime();
      for (const message of rows) {
        if (message.Attempts > 0 && new Date(message.UpdatedAt).getTime() + backoffMs(message.Attempts) > nowMs) continue;
        processed += 1;
        const provider = message.Channel === 'Email' ? providers.email : providers.sms;
        try {
          await provider.send(message);
          await db.query("UPDATE platform_Messages SET Status = 'Sent', SentAt = ?, Attempts = Attempts + 1 WHERE Id = ?", [
            clock.now(),
            message.Id,
          ]);
        } catch (error) {
          const attempts = message.Attempts + 1;
          const status = attempts > MAX_RETRIES ? 'Failed' : 'Queued';
          await db.query('UPDATE platform_Messages SET Status = ?, Attempts = ?, UpdatedAt = ? WHERE Id = ?', [
            status,
            attempts,
            clock.now(),
            message.Id,
          ]);
          logger.warn('Message send failed', { messageId: message.Id, channel: message.Channel, attempts, status, error });
        }
      }
    } catch (error) {
      logger.error('Message worker failed', { error });
    } finally {
      running = false;
    }
    return processed;
  }

  return {
    runOnce,
    start() {
      if (!timer) timer = setInterval(runOnce, intervalMs);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
