// One-off: copies the photos of entries imported from the old Ciibo Contracting app into Crewline's storage
// and links them to the imported entries.
//
//   node scripts/copy-legacy-crew-photos.js <export.sql> --source-bucket <bucket> [--source-region us-east-2]
//        [--source-profile <aws profile>] [--source-strip-prefix <prefix>] [--tenant ciibo-contracting] [--dry-run]
//
// --source-strip-prefix reads objects copied elsewhere without their old folder: with ciibo-crew-activity/,
// the export's ciibo-crew-activity/2026/10/x.jpg is read from 2026/10/x.jpg in the source bucket.
//
// The export is the .sql file the old app's export-ciibo.js wrote. Source objects are read with --source-profile
// (an AWS profile allowed to read the old bucket's ciibo-crew-activity/ prefix) or, without it, the default
// credentials. They are written through Crewline's own storage (CREWLINE_S3_BUCKET, S3_BUCKET, or local disk in
// Development) under apps/crewline/{tenantId}/{YYYY}/{MM}/, keeping each photo's UUID. Entries that already
// have a photo are skipped, so the script can be run again after a failure.
import fs from 'node:fs';
import mysql from 'mysql2/promise';
import { loadConfig, readDbConfig } from '../platform/src/config.js';
import { createStorageService } from '../platform/src/services/storage.js';

function parseArgs(argv) {
  const args = { file: null, sourceRegion: 'us-east-2', tenant: 'ciibo-contracting', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--source-bucket') args.sourceBucket = argv[++i];
    else if (arg === '--source-region') args.sourceRegion = argv[++i];
    else if (arg === '--source-profile') args.sourceProfile = argv[++i];
    else if (arg === '--source-strip-prefix') args.stripPrefix = argv[++i];
    else if (arg === '--tenant') args.tenant = argv[++i];
    else if (!args.file) args.file = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!args.file || (!args.sourceBucket && !args.dryRun)) {
    throw new Error('Usage: node scripts/copy-legacy-crew-photos.js <export.sql> --source-bucket <bucket> [--source-region r] [--source-profile p] [--source-strip-prefix p] [--tenant slug] [--dry-run]');
  }
  return args;
}

// Reads the rows of one table's INSERT statements in the export (values: NULL, numbers, quoted strings).
function parseInserts(sql, table) {
  const value = (src, i) => {
    if (src[i] === "'") {
      let out = '';
      for (i++; src[i] !== "'"; ) {
        if (src[i] === '\\') {
          out += { n: '\n', r: '\r', t: '\t', 0: '\0', Z: '\x1a' }[src[i + 1]] ?? src[i + 1];
          i += 2;
        } else out += src[i++];
      }
      return [out, i + 1];
    }
    const m = /^(NULL|-?[\d.eE+-]+)/.exec(src.slice(i, i + 64));
    if (!m) throw new Error(`Unreadable value in ${table} at ${i}`);
    return [m[1] === 'NULL' ? null : Number(m[1]), i + m[1].length];
  };
  const rows = [];
  const re = new RegExp('INSERT INTO `' + table + '` \\(([^)]*)\\) VALUES\\n', 'g');
  for (let m; (m = re.exec(sql)); ) {
    const cols = m[1].split(',').map((c) => c.trim().replace(/`/g, ''));
    let i = re.lastIndex;
    for (;;) {
      i++; // (
      const row = {};
      for (const col of cols) {
        [row[col], i] = value(sql, i);
        if (sql[i] === ',') i += 2;
      }
      rows.push(row);
      i++; // )
      if (sql[i] === ';') break;
      i += 2; // ,\n
    }
  }
  return rows;
}

const uuidOf = (key) => /([0-9a-f-]{36})(-thumb)?\.jpg$/i.exec(key || '')?.[1] || null;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig();
  const sql = fs.readFileSync(args.file, 'utf8');
  const users = new Map(parseInserts(sql, 'users').map((u) => [u.userId, u]));
  const activities = parseInserts(sql, 'CiiboCrewActivity').filter((a) => a.PhotoS3Key);

  const platformDb = await mysql.createConnection(config.db);
  const [[tenant]] = await platformDb.query('SELECT Id FROM platform_Tenants WHERE Slug = ?', [args.tenant]);
  await platformDb.end();
  if (!tenant) throw new Error(`No tenant with slug ${args.tenant}.`);

  const db = await mysql.createConnection({ ...readDbConfig(config.env, 'CREWLINE_'), timezone: 'Z', dateStrings: ['DATE'] });
  const storage = (await createStorageService(config.storage)).forApplication('crewline');
  let source = null;
  if (!args.dryRun) {
    const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
    const client = new S3Client({ region: args.sourceRegion, ...(args.sourceProfile ? { profile: args.sourceProfile } : {}) });
    source = async (key) => {
      const sourceKey = args.stripPrefix && key.startsWith(args.stripPrefix) ? key.slice(args.stripPrefix.length) : key;
      const result = await client.send(new GetObjectCommand({ Bucket: args.sourceBucket, Key: sourceKey }));
      return Buffer.from(await result.Body.transformToByteArray());
    };
  }

  const counts = { copied: 0, alreadyHasPhoto: 0, notMatched: 0, failed: 0 };
  try {
    for (const a of activities) {
      const foreman = users.get(a.ForemanUserId);
      const [[target]] = await db.query(
        `SELECT a.Id, a.LocalDate, a.PhotoKey FROM crewline_Activities a JOIN crewline_Members m ON m.Id = a.ForemanMemberId
         WHERE a.TenantId = ? AND a.ActivityWhen = ? AND a.ActivityType = ? AND m.FirstName = ? AND m.LastName = ?`,
        [tenant.Id, new Date(`${a.When.replace(' ', 'T')}Z`), a.ActivityType === 0 ? 'StartOfDay' : 'EndOfDay', foreman?.FirstName, foreman?.LastName],
      );
      const label = `old entry ${a.Id}`;
      if (!target) {
        counts.notMatched++;
        console.warn(`${label}: no matching Crewline entry`);
        continue;
      }
      if (target.PhotoKey) {
        counts.alreadyHasPhoto++;
        continue;
      }
      const uuid = uuidOf(a.PhotoS3Key);
      const [year, month] = target.LocalDate.split('-');
      const base = `apps/crewline/${tenant.Id}/${year}/${month}/${uuid}`;
      const photoKey = `${base}.jpg`;
      const thumbnailKey = a.ThumbnailS3Key ? `${base}-thumb.jpg` : null;
      if (args.dryRun) {
        console.log(`${label} -> entry ${target.Id}: ${a.PhotoS3Key} -> ${photoKey}`);
        counts.copied++;
        continue;
      }
      try {
        // The old app already rotated, stripped and resized these, the same way Crewline does, so they are copied as they are.
        await storage.put(photoKey, await source(a.PhotoS3Key), 'image/jpeg');
        if (thumbnailKey) await storage.put(thumbnailKey, await source(a.ThumbnailS3Key), 'image/jpeg');
        await db.query('UPDATE crewline_Activities SET PhotoKey = ?, ThumbnailKey = ? WHERE Id = ? AND PhotoKey IS NULL', [photoKey, thumbnailKey, target.Id]);
        counts.copied++;
        console.log(`${label} -> entry ${target.Id}: copied`);
      } catch (error) {
        counts.failed++;
        console.error(`${label} -> entry ${target.Id}: ${error.name || 'Error'}: ${error.message}`);
      }
    }
  } finally {
    await db.end();
  }
  console.log(args.dryRun ? 'Dry run, nothing copied:' : 'Done:', counts);
  if (counts.failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
