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

async function createS3Driver({ bucket, region }) {
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const client = new S3Client({ region });
  return {
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async get(key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return result.Body instanceof Readable ? result.Body : Readable.from(result.Body);
      } catch (error) {
        if (error.name === 'NoSuchKey') throw notFound('File not found.', 'FileNotFound');
        throw error;
      }
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async presign(key) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: PRESIGN_SECONDS });
    },
  };
}

// S3 when S3_BUCKET is set, otherwise files on local disk (Development and tests).
export async function createStorageService(storageConfig) {
  const driver = storageConfig.bucket ? await createS3Driver(storageConfig) : createLocalDriver(storageConfig.localDir);

  function scoped(prefix) {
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
    platform: scoped('platform/'),
    forApplication: (slug) => scoped(`apps/${slug}/`),
    readAny: (key) => driver.get(key),
  };
}
