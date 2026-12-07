// platform_AuditLog holds platform activity only. Applications keep their own {slug}_AuditLog.
export function createAuditService({ db, logger }) {
  async function record({ userId = null, applicationId = null, tenantId = null, action, entityName, entityId = null }) {
    try {
      await db.query(
        'INSERT INTO platform_AuditLog (UserId, ApplicationId, TenantId, Action, EntityName, EntityId) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, applicationId, tenantId, action, entityName, entityId == null ? null : String(entityId)],
      );
    } catch (error) {
      logger.error('Audit write failed', { error, action, entityName });
    }
  }
  return { record };
}
