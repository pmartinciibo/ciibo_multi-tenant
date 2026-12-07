import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { ROOT_DIR } from '../platform/src/config.js';
import { normalizeEmail } from '../platform/src/contact.js';

const SETUP_SQL = path.join(ROOT_DIR, 'db', 'setup.sql');

// Runs db/setup.sql on an empty database and adds the first root user.
// `recreate` drops and recreates the database first; only the test suite uses it.
export async function setupDatabase({ db, rootAdminEmail, recreate = false }) {
  if (!/^[A-Za-z0-9_]+$/.test(db.database)) throw new Error(`Invalid database name: ${db.database}`);
  const { database, ...connectionOptions } = db;
  const connection = await mysql.createConnection({ ...connectionOptions, multipleStatements: true });
  try {
    if (recreate) await connection.query(`DROP DATABASE IF EXISTS \`${db.database}\``);
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    await connection.query(`USE \`${db.database}\``);
    const [[{ count }]] = await connection.query('SELECT COUNT(*) AS count FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [db.database]);
    if (count > 0) throw new Error(`Database ${db.database} already has ${count} tables. Setup runs only once, on an empty database.`);
    await connection.query(fs.readFileSync(SETUP_SQL, 'utf8'));
    const email = rootAdminEmail ? normalizeEmail(rootAdminEmail) : null;
    if (email) await connection.query("INSERT INTO platform_Users (Scope, EmailAddress, Status) VALUES ('Root', ?, 'Active')", [email]);
    return { database: db.database, rootAdminEmail: email };
  } finally {
    await connection.end();
  }
}
