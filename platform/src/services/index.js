import { createPool } from '../db.js';
import { readDbConfig as readEnvDbConfig } from '../config.js';
import { hasRight } from '../rights.js';
import { pagedList } from '../listing.js';
import { createApplicationService } from './applications.js';
import { createAuditService } from './audit.js';
import { createCodeService } from './codes.js';
import { createMessageService } from './messages.js';
import { createSessionService } from './sessions.js';
import { createSettingsService } from './settings.js';
import { createStorageService } from './storage.js';
import { createTenantService } from './tenants.js';
import { createUserService } from './users.js';

export const systemClock = { now: () => new Date() };

export async function createServices({ config, db, logger, clock = systemClock, storage }) {
  const deps = { db, config, clock, logger };
  return {
    clock,
    users: createUserService(deps),
    sessions: createSessionService(deps),
    codes: createCodeService(deps),
    tenants: createTenantService(deps),
    applications: createApplicationService(deps),
    settings: createSettingsService(deps),
    messages: createMessageService(deps),
    audit: createAuditService(deps),
    storage: storage || (await createStorageService(config.storage)),
  };
}

// The platform service interfaces an application may use. Each application gets its own database
// connection from its own .env keys ({SLUG}_DB_*), so it can move to a separate database later.
export function createAppServicesFactory({ config, services, logger, appPools = new Map() }) {
  return function createAppServices(application) {
    const prefix = `${application.Slug.toUpperCase().replace(/-/g, '_')}_`;
    if (!appPools.has(application.Slug)) appPools.set(application.Slug, createPool(readEnvDbConfig(config.env, prefix)));
    return {
      db: appPools.get(application.Slug),
      clock: services.clock,
      logger: logger.child({ app: application.Slug }),
      settings: services.settings.forApplication(application.Id),
      storage: services.storage.forApplication(application.Slug),
      messages: { enqueue: services.messages.enqueue },
      users: {
        getById: async (id) => {
          const user = await services.users.getById(id);
          return user && user.ApplicationId === application.Id ? user : null;
        },
        rolesFor: services.users.rolesFor,
      },
      tenants: {
        get: async (id) => {
          const tenant = await services.tenants.get(id);
          return tenant && tenant.ApplicationId === application.Id ? tenant : null;
        },
      },
      roles: { list: () => services.applications.listRoles(application.Id) },
      // Paged, sorted, searchable lists on the application's own database. See platform/src/listing.js.
      pagedList: (query, spec) => pagedList(appPools.get(application.Slug), query, spec),
      hasRight,
    };
  };
}
