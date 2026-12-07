// The shared Settings table. A lookup falls back from user to tenant to application level.
export function createSettingsService({ db }) {
  async function get({ applicationId = null, tenantId = null, userId = null }, name) {
    const [rows] = await db.query(
      `SELECT Value, UserKey, TenantKey FROM platform_Settings
       WHERE Name = ? AND ApplicationKey = ? AND TenantKey IN (0, ?) AND UserKey IN (0, ?)
       ORDER BY UserKey DESC, TenantKey DESC LIMIT 1`,
      [name, applicationId || 0, tenantId || 0, userId || 0],
    );
    return rows[0] ? rows[0].Value : null;
  }

  async function set({ applicationId = null, tenantId = null, userId = null }, name, value) {
    await db.query(
      `INSERT INTO platform_Settings (ApplicationId, TenantId, UserId, Name, Value) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Value = VALUES(Value)`,
      [applicationId, tenantId, userId, name, String(value ?? '')],
    );
  }

  // An application reads and writes only rows with its own ApplicationId.
  function forApplication(applicationId) {
    return {
      get: (scope, name) => get({ ...scope, applicationId }, name),
      set: (scope, name, value) => set({ ...scope, applicationId }, name, value),
    };
  }

  return { get, set, forApplication };
}
