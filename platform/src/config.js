import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const ENVIRONMENTS = ['Development', 'Staging', 'Production'];

function resolvePath(value, fallback) {
  const chosen = value || fallback;
  return path.isAbsolute(chosen) ? chosen : path.resolve(ROOT_DIR, chosen);
}

export function readDbConfig(env, prefix = '') {
  return {
    host: env[`${prefix}DB_HOST`] || env.DB_HOST || 'localhost',
    port: Number(env[`${prefix}DB_PORT`] || env.DB_PORT || 3306),
    user: env[`${prefix}DB_USER`] || env.DB_USER || 'root',
    password: env[`${prefix}DB_PASSWORD`] ?? env.DB_PASSWORD ?? '',
    database: env[`${prefix}DB_NAME`] || env.DB_NAME || 'ciibo',
  };
}

export function loadConfig(env = process.env) {
  const environment = ENVIRONMENTS.includes(env.ENVIRONMENT) ? env.ENVIRONMENT : 'Production';
  const isDev = environment === 'Development';
  const sessionSecret = env.SESSION_SECRET || (isDev ? 'development-only-session-secret' : '');
  if (!sessionSecret) throw new Error('SESSION_SECRET must be set outside Development.');

  return {
    environment,
    isDev,
    port: Number(env.PORT || 3000),
    rootDomain: (env.ROOT_DOMAIN || 'ciibo.com').toLowerCase(),
    sessionSecret,
    db: readDbConfig(env),
    env,
    logDir: resolvePath(env.LOG_DIR, 'logs'),
    logRetentionDays: 7,
    backupPath: env.BACKUP_PATH ? resolvePath(env.BACKUP_PATH) : '',
    mysqldumpPath: env.MYSQLDUMP_PATH || 'mysqldump',
    messageDelivery: env.MESSAGE_DELIVERY === 'Log' ? 'Log' : 'Send',
    outlook: {
      tenantId: env.OUTLOOK_TENANT_ID || '',
      clientId: env.OUTLOOK_CLIENT_ID || '',
      clientSecret: env.OUTLOOK_CLIENT_SECRET || '',
      sender: env.OUTLOOK_SENDER || '',
    },
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID || '',
      authToken: env.TWILIO_AUTH_TOKEN || '',
      from: env.TWILIO_FROM || '',
    },
    storage: {
      bucket: env.S3_BUCKET || '',
      region: env.S3_REGION || 'us-east-1',
      localDir: resolvePath(env.STORAGE_LOCAL_DIR, 'storage'),
    },
    limits: {
      maxRequestBytes: 15 * 1024 * 1024,
      codeTtlMinutes: 10,
      codeResendSeconds: 120,
      maxFailedLogins: 5,
      lockMinutes: 30,
      invitationTtlHours: 24,
      sessionIdleDays: 7,
    },
  };
}
