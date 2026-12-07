import React from 'react';
import { UserManager } from './UserManager.jsx';
import { Panel } from './ui/layout.jsx';

// The tenant's own Users page: a user with ManageUsers manages users of this tenant only.
export function TenantUsers() {
  return (
    <Panel>
      <UserManager apiBase="/api/v1/platform/users" rolesUrl="/api/v1/platform/users/roles" />
    </Panel>
  );
}
