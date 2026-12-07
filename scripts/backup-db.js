// npm run backup — one backup now, outside the server's 24-hour schedule.
import { loadConfig } from '../platform/src/config.js';
import { createLogger } from '../platform/src/logger.js';
import { runBackup } from '../platform/src/jobs/backup.js';

const config = loadConfig();
if (!config.backupPath) {
  console.error('Set BACKUP_PATH in .env first.');
  process.exit(1);
}
const logger = createLogger({ logDir: config.logDir, retentionDays: config.logRetentionDays, echo: true });
try {
  const file = await runBackup({ config, logger });
  console.log(`Backup written: ${file}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
