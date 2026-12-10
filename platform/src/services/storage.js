import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { badRequest, notFound } from '../errors.js';

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_.-]*$/i;
const PRESIGN_SECONDS = 15 * 60;

// Platform keys live under platform/, application keys under apps/{slug}/. Anything else is rejected.
export function assertAllowedKey(key, prefix) {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key) || key.includes('..') || key.includes('//')) {
    throw badRequest('Invalid storage key.', 'InvalidStorageKey');
  }
  if (!key.startsWith(prefix)) throw badRequest('Storage key is outside the allowed prefix.', 'InvalidStorageKey');
}

function createLocalDriver(localDir) {
  const fileFor = (key) => path.join(localDir, ...key.split('/'));
  return {
    async put(key, body) {
      const file = fileFor(key);
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, body);
    },
    async get(key) {
      const file = fileFor(key);
      if (!fs.existsSync(file)) throw notFound('File not found.', 'FileNotFound');
      return fs.createReadStream(file);
    },
    async delete(key) {
      await fs.promises.rm(fileFor(key), { force: true });
    },
    async presign(key) {
      return `/_storage/${key}`;
    },
  };
}

// Objects are written without an ACL, so they keep the bucket's private default. Credentials come from the
// AWS SDK's default chain: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, a profile, or the server's role.
function createS3Driver({ bucket, region }) {
  let ready;
  const sdk = () => {
    ready ||= Promise.all([import('@aws-sdk/client-s3'), import('@aws-sdk/s3-request-presigner')]).then(([s3, presigner]) => ({
      ...s3,
      getSignedUrl: presigner.getSignedUrl,
      client: new s3.S3Client({ region }),
    }));
    return ready;
  };
  return {
    async put(key, body, contentType) {
      const { client, PutObjectCommand } = await sdk();
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async get(key) {
      const { client, GetObjectCommand } = await sdk();
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return result.Body instanceof Readable ? result.Body : Readable.from(result.Body);
      } catch (error) {
        if (error.name === 'NoSuchKey') throw notFound('File not found.', 'FileNotFound');
        throw error;
      }
    },
    async delete(key) {
      const { client, DeleteObjectCommand } = await sdk();
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async presign(key) {
      const { client, GetObjectCommand, getSignedUrl } = await sdk();
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: PRESIGN_SECONDS });
    },
  };
}

// S3 when a bucket is set, otherwise files on local disk (Development and tests).
// Platform files use S3_BUCKET. Each application may have its own bucket ({SLUG}_S3_BUCKET, see config.js);
// without one it shares the platform's.
export async function createStorageService(storageConfig) {
  const driverFor = ({ bucket, region }) => (bucket ? createS3Driver({ bucket, region }) : createLocalDriver(storageConfig.localDir));
  const driver = driverFor(storageConfig);
  const appDrivers = new Map();
  function appDriver(slug) {
    const target = storageConfig.forSlug?.(slug);
    if (!target || target.bucket === storageConfig.bucket) return driver;
    if (!appDrivers.has(slug)) appDrivers.set(slug, driverFor(target));
    return appDrivers.get(slug);
  }

  function scoped(prefix, driver) {
    return {
      prefix,
      async put(key, body, contentType) {
        assertAllowedKey(key, prefix);
        await driver.put(key, body, contentType);
      },
      async get(key) {
        assertAllowedKey(key, prefix);
        return driver.get(key);
      },
      async delete(key) {
        assertAllowedKey(key, prefix);
        await driver.delete(key);
      },
      async presign(key) {
        assertAllowedKey(key, prefix);
        return driver.presign(key);
      },
    };
  }

  return {
    isLocal: !storageConfig.bucket,
    platform: scoped('platform/', driver),
    forApplication: (slug) => scoped(`apps/${slug}/`, appDriver(slug)),
    readAny: (key) => driver.get(key),
  };
}
