import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;

// Writes a mysqldump of the database to BACKUP_PATH. Credentials go through the environment, not the command line.
export function runBackup({ config, logger }) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(config.backupPath, { recursive: true });
    const file = path.join(config.backupPath, `${config.db.database}-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
    const out = fs.createWriteStream(file);
    const child = spawn(
      config.mysqldumpPath,
      ['--single-transaction', '--routines', '--host', config.db.host, '--port', String(config.db.port), '--user', config.db.user, config.db.database],
      { env: { ...process.env, MYSQL_PWD: config.db.password } },
    );
    child.stdout.pipe(out);
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        logger.info('Database backup written', { file });
        resolve(file);
      } else {
        fs.rmSync(file, { force: true });
        reject(new Error(`mysqldump exited with ${code}: ${stderr.trim()}`));
      }
    });
  });
}

// Backs up the database once every 24 hours while the service runs.
export function scheduleBackups({ config, logger }) {
  if (!config.backupPath) {
    logger.warn('BACKUP_PATH is not set; daily backups are off.');
    return () => {};
  }
  const run = () => runBackup({ config, logger }).catch((error) => logger.error('Database backup failed', { error }));
  const timer = setInterval(run, DAY_MS);
  setTimeout(run, 60_000).unref();
  return () => clearInterval(timer);
}
