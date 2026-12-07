import { withTransaction, isDuplicateKey } from '../db.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { isValidTenantSlug } from '../routing/hosts.js';

const EDITABLE = ['Name', 'StateCode', 'Status', 'PaymentTier', 'MonthlyPaymentCharge', 'CurrencyCode'];

export function createTenantService({ db }) {
  async function get(id) {
    const [rows] = await db.query('SELECT * FROM platform_Tenants WHERE Id = ?', [id]);
    return rows[0] || null;
  }

  async function list(applicationId) {
    const [rows] = applicationId
      ? await db.query('SELECT * FROM platform_Tenants WHERE ApplicationId = ? ORDER BY Name', [applicationId])
      : await db.query('SELECT * FROM platform_Tenants ORDER BY ApplicationId, Name');
    return rows;
  }

  // Creates the tenant and runs `afterCreate` (the first Owner's invitation) in the same transaction.
  async function create({ application, topLevelPaths, values, afterCreate }) {
    if (!isValidTenantSlug(values.Slug, topLevelPaths)) {
      throw badRequest('That slug is reserved or not valid. Use lowercase letters, numbers and hyphens.', 'InvalidSlug');
    }
    return withTransaction(db, async (conn) => {
      let result;
      try {
        [result] = await conn.query(
          `INSERT INTO platform_Tenants (ApplicationId, Name, Slug, StateCode, Status, PaymentTier, MonthlyPaymentCharge, CurrencyCode)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            application.Id,
            values.Name,
            values.Slug,
            values.StateCode,
            values.Status || 'Enabled',
            values.PaymentTier || 'Free',
            values.MonthlyPaymentCharge ?? 0,
            values.CurrencyCode || 'USD',
          ],
        );
      } catch (error) {
        if (isDuplicateKey(error)) throw conflict('That slug is already used in this application.', 'SlugTaken');
        throw error;
      }
      const [rows] = await conn.query('SELECT * FROM platform_Tenants WHERE Id = ?', [result.insertId]);
      const extra = afterCreate ? await afterCreate(conn, rows[0]) : null;
      return { tenant: rows[0], extra };
    });
  }

  async function update(id, values) {
    const sets = EDITABLE.filter((key) => values[key] !== undefined);
    if (!sets.length) return get(id);
    const [result] = await db.query(
      `UPDATE platform_Tenants SET ${sets.map((key) => `${key} = ?`).join(', ')} WHERE Id = ?`,
      [...sets.map((key) => values[key]), id],
    );
    if (!result.affectedRows) throw notFound('Tenant not found.', 'TenantNotFound');
    return get(id);
  }

  async function setLogoKey(id, logoKey) {
    await db.query('UPDATE platform_Tenants SET LogoKey = ? WHERE Id = ?', [logoKey, id]);
  }

  return { get, list, create, update, setLogoKey };
}
