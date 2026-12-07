import React from 'react';
import { UserManager } from './UserManager.jsx';

// The tenant's own Users page: a user with ManageUsers manages users of this tenant only.
export function TenantUsers() {
  return (
    <div>
      <h1>Users</h1>
      <UserManager apiBase="/api/v1/platform/users" rolesUrl="/api/v1/platform/users/roles" />
    </div>
  );
}
