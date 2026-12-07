import { createApp } from './app.js';
import { Registry } from './apps/registry.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { scheduleBackups } from './jobs/backup.js';
import { createLogger } from './logger.js';
import { createProviders } from './messaging/providers.js';
import { createMessageWorker } from './services/messages.js';
import { createAppServicesFactory, createServices } from './services/index.js';

const config = loadConfig();
const logger = createLogger({ logDir: config.logDir, retentionDays: config.logRetentionDays, echo: config.isDev });
const db = createPool(config.db);
const services = await createServices({ config, db, logger });
const registry = new Registry({ db, logger, createAppServices: createAppServicesFactory({ config, services, logger }) });
const app = createApp({ config, services, registry, logger });

const worker = createMessageWorker({ db, clock: services.clock, providers: createProviders(config, logger), logger });
worker.start();
const stopBackups = scheduleBackups({ config, logger });

const server = app.listen(config.port, () => {
  logger.info('Ciibo platform listening', { port: config.port, environment: config.environment });
  if (config.isDev) {
    console.log(`\n  Root:     http://${config.rootDomain}.localhost:${config.port}/`);
    console.log(`  Crewline: http://crewline.${config.rootDomain}.localhost:${config.port}/ciibo-contracting/\n`);
  }
});

function shutdown(signal) {
  logger.info('Shutting down', { signal });
  worker.stop();
  stopBackups();
  server.close(() => db.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
