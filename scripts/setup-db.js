// npm run db:setup — one-time creation of every table, the seed data and the first root user.
import { loadConfig } from '../platform/src/config.js';
import { setupDatabase } from '../db/setup.js';

const config = loadConfig();
const rootAdminEmail = process.env.ROOT_ADMIN_EMAIL;
if (!rootAdminEmail) console.warn('ROOT_ADMIN_EMAIL is not set: no root user will be created.');

try {
  const result = await setupDatabase({ db: config.db, rootAdminEmail });
  console.log(`Database ${result.database} is ready.${result.rootAdminEmail ? ` Root user: ${result.rootAdminEmail}` : ''}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
