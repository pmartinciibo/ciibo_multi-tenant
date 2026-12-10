# Ciibo platform and Crewline

A multi-tenant Node.js platform (Express, MySQL, React pages built with Vite) and its first application, Crewline.
The design is in the Ciibo Platform Technical Design Document.

## Folders

| Folder | What it holds |
| --- | --- |
| `platform/src` | Server: host routing, sessions and login, admin and user APIs, page shell, services |
| `platform/pages` | React screens for login, administration and tenant users (built to `platform/static/build`) |
| `platform/templates` | The platform HTML template |
| `apps/crewline` | Crewline: `manifest.json`, `app.js`, `api/`, `lib/` (rules, cost, time), `pages/` (React), `static/` |
| `db/setup.sql` | One-time creation of every table and the seed data |
| `scripts` | `setup-db.js`, `backup-db.js`, `copy-legacy-crew-photos.js` |

## First run (Development)

1. Copy `.env.example` to `.env` and fill in `DB_*` (and `CREWLINE_DB_*` if Crewline uses other credentials).
   Keep `ENVIRONMENT=Development` and `MESSAGE_DELIVERY=Log`. Set `ROOT_ADMIN_EMAIL` to your address.
2. `npm install`
3. `npm run db:setup` creates the tables in an empty `DB_NAME` database, seeds Crewline and the
   "Ciibo Contracting" tenant, and adds the root user. It refuses to run on a database that already has tables.
4. `npm run build` builds the React bundles.
5. `npm run dev` starts the server on port 3000 and restarts it on changes.

Browsers send `*.localhost` to 127.0.0.1, and in Development the server drops `.localhost` and the port from the host,
so no IIS or hosts file is needed:

- Root administration: http://ciibo.com.localhost:3000/
- Crewline tenant (path form): http://crewline.ciibo.com.localhost:3000/ciibo-contracting/
- Crewline tenant (secondary domain): http://ciibo-contracting.crewline.tech.localhost:3000/

In Development, login skips the code step: the email address or phone number alone signs in.
To get into the tenant, sign in to root administration, add a user with the Owner role to the tenant (any invitation
channel), then sign in at the tenant address with that user's email address. With `MESSAGE_DELIVERY=Log`, invitation
emails and texts, links included, are written to the log instead of being sent.

## Tests

`npm test` runs the unit tests and the routing API tests. These need no database.

The login, lockout and invitation API tests run against MySQL only when `TEST_DB_NAME` is set (for example
`ciibo_test`). They **drop and recreate** that database on every run, using the `DB_*` credentials.

## Other commands

- `npm start` runs the server without watching (for the Windows service).
- `npm run backup` writes one `mysqldump` backup to `BACKUP_PATH`. The server also backs up every 24 hours.

## Production notes

- IIS forwards to Node on the same machine with `preserveHostHeader`. Node trusts `X-Forwarded-*` from loopback only.
- `ENVIRONMENT=Production` needs `SESSION_SECRET`, and sends login codes through Outlook (OAuth2) and Twilio when
  `MESSAGE_DELIVERY=Send`.
- Files go to S3 when a bucket is set, otherwise to `STORAGE_LOCAL_DIR`. Platform files (tenant logos, under
  `platform/`) use `S3_BUCKET` / `S3_REGION`. Each application can have its own bucket, `{SLUG}_S3_BUCKET` /
  `{SLUG}_S3_REGION` (for example `CREWLINE_S3_BUCKET`), and otherwise shares the platform's. Buckets stay private:
  objects are written without an ACL, Crewline photos stream through `GET /api/v1/crewline/activities/:id/photo`,
  and logos use 15-minute pre-signed URLs. AWS credentials come from the SDK's default chain
  (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `.env`, an AWS profile, or the server's role).
- `node scripts/copy-legacy-crew-photos.js <export.sql> --source-bucket <bucket> --source-profile <profile>` copies the
  photos of entries imported from the old Ciibo Contracting app into Crewline's storage. `--dry-run` only lists them.
