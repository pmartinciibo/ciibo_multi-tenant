import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;

// Structured JSON lines, one daily file per UTC date, kept for `retentionDays`.
export function createLogger({ logDir, retentionDays = 7, echo = false, silent = false }) {
  if (!silent) fs.mkdirSync(logDir, { recursive: true });
  let lastPrune = 0;

  function prune(now) {
    if (now - lastPrune < DAY_MS / 24) return;
    lastPrune = now;
    for (const name of fs.readdirSync(logDir)) {
      const match = /^(\d{4}-\d{2}-\d{2})\.log$/.exec(name);
      if (match && now - Date.parse(`${match[1]}T00:00:00Z`) > retentionDays * DAY_MS) {
        fs.rmSync(path.join(logDir, name), { force: true });
      }
    }
  }

  function write(level, message, fields = {}) {
    const now = new Date();
    const entry = { time: now.toISOString(), level, message, ...fields };
    if (fields.error instanceof Error) {
      entry.error = { message: fields.error.message, code: fields.error.code, stack: fields.error.stack };
    }
    const line = JSON.stringify(entry);
    if (echo) console.log(line);
    if (silent) return;
    fs.appendFile(path.join(logDir, `${entry.time.slice(0, 10)}.log`), `${line}\n`, () => {});
    try {
      prune(now.getTime());
    } catch {
      // Pruning is best-effort.
    }
  }

  const logger = {
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    child(bound) {
      return {
        info: (m, f) => write('info', m, { ...bound, ...f }),
        warn: (m, f) => write('warn', m, { ...bound, ...f }),
        error: (m, f) => write('error', m, { ...bound, ...f }),
        child: (more) => logger.child({ ...bound, ...more }),
      };
    },
  };
  return logger;
}

export function createSilentLogger() {
  return createLogger({ logDir: '.', silent: true });
}
