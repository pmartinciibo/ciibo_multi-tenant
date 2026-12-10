import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const ENVIRONMENTS = ['Development', 'Staging', 'Production'];

function resolvePath(value, fallback) {
  const chosen = value || fallback;
  return path.isAbsolute(chosen) ? chosen : path.resolve(ROOT_DIR, chosen);
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function readDbConfig(env, prefix = '') {
  const read = (key) => env[`${prefix}${key}`] || env[key] || '';
  const host = read('DB_HOST') || 'localhost';
  const config = {
    host,
    port: Number(read('DB_PORT') || 3306),
    user: read('DB_USER') || 'root',
    password: env[`${prefix}DB_PASSWORD`] ?? env.DB_PASSWORD ?? '',
    database: read('DB_NAME') || 'ciibo',
  };

  // MySQL's caching_sha2_password sends the password encrypted with the server's RSA key when the
  // connection has no TLS. Fetching that key unverified is safe only on loopback, where no network
  // sits between us and the server. Remote hosts use TLS (DB_SSL / DB_SSL_CA) or a pinned key.
  const sslCa = read('DB_SSL_CA');
  if (sslCa || read('DB_SSL') === 'true') config.ssl = sslCa ? { ca: fs.readFileSync(resolvePath(sslCa), 'utf8') } : {};
  const publicKey = read('DB_SERVER_PUBLIC_KEY');
  if (publicKey) config.serverPublicKey = fs.readFileSync(resolvePath(publicKey), 'utf8');
  if (!config.ssl && !config.serverPublicKey && LOOPBACK_HOSTS.has(host.toLowerCase())) config.allowPublicKeyRetrieval = true;
  return config;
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
      // An application's own bucket ({SLUG}_S3_BUCKET, {SLUG}_S3_REGION), falling back to the platform's.
      forSlug: (slug) => {
        const prefix = `${slug.toUpperCase().replace(/-/g, '_')}_`;
        return {
          bucket: env[`${prefix}S3_BUCKET`] || env.S3_BUCKET || '',
          region: env[`${prefix}S3_REGION`] || env.S3_REGION || 'us-east-1',
        };
      },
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
