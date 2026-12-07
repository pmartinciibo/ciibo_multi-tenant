import { withTransaction, isDuplicateKey } from '../db.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { isValidTenantSlug } from '../routing/hosts.js';
import { pagedList } from '../listing.js';

const EDITABLE = ['Name', 'StateCode', 'Status', 'PaymentTier', 'MonthlyPaymentCharge', 'CurrencyCode'];

// Tenants belong to one application. Name and slug are each unique within that application only.
function duplicateTenantError(error) {
  if (/UQ_Tenants_Application_Name/.test(error.sqlMessage || error.message || '')) {
    return conflict('Another tenant in this application already has that name.', 'NameTaken');
  }
  return conflict('That slug is already used in this application.', 'SlugTaken');
}

export function createTenantService({ db }) {
  async function get(id) {
    const [rows] = await db.query('SELECT * FROM platform_Tenants WHERE Id = ?', [id]);
    return rows[0] || null;
  }

  // One page of tenants with their application's name.
  // query: page, pageSize, sort, sortDir, search, applicationId, status, tier.
  async function list(query = {}) {
    const applicationId = Number.parseInt(query.applicationId, 10) || null;
    const status = ['Enabled', 'Disabled', 'Suspended'].includes(query.status) ? query.status : null;
    const tier = ['Free', 'Paid'].includes(query.tier) ? query.tier : null;
    return pagedList(db, query, {
      select: 't.*, a.Name AS ApplicationName',
      from: 'platform_Tenants t JOIN platform_Applications a ON a.Id = t.ApplicationId',
      where: '(? IS NULL OR t.ApplicationId = ?) AND (? IS NULL OR t.Status = ?) AND (? IS NULL OR t.PaymentTier = ?)',
      params: [applicationId, applicationId, status, status, tier, tier],
      sorts: {
        name: 't.Name',
        slug: 't.Slug',
        application: 'a.Name',
        state: 't.StateCode',
        tier: 't.PaymentTier',
        charge: 't.MonthlyPaymentCharge',
        status: 't.Status',
        createdAt: 't.CreatedAt',
      },
      defaultSort: { key: 'name', dir: 'asc' },
      search: ['t.Name', 't.Slug'],
      idColumn: 't.Id',
    });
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
        if (isDuplicateKey(error)) throw duplicateTenantError(error);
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
    let result;
    try {
      [result] = await db.query(
        `UPDATE platform_Tenants SET ${sets.map((key) => `${key} = ?`).join(', ')} WHERE Id = ?`,
        [...sets.map((key) => values[key]), id],
      );
    } catch (error) {
      if (isDuplicateKey(error)) throw duplicateTenantError(error);
      throw error;
    }
    if (!result.affectedRows) throw notFound('Tenant not found.', 'TenantNotFound');
    return get(id);
  }

  async function setLogoKey(id, logoKey) {
    await db.query('UPDATE platform_Tenants SET LogoKey = ? WHERE Id = ?', [logoKey, id]);
  }

  return { get, list, create, update, setLogoKey };
}
