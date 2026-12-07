// Platform rights. Bits from 4 upward belong to applications, which declare them in manifest.json.
export const Rights = Object.freeze({
  None: 0,
  Owner: 1,
  ManageUsers: 2,
});

export const PLATFORM_ROLES = Object.freeze([
  { name: 'Owner', rights: Rights.Owner },
  { name: 'ManageUsers', rights: Rights.ManageUsers },
]);

export function combineRights(roles) {
  return roles.reduce((mask, role) => (role.Status === 'Disabled' ? mask : mask | Number(role.Rights || 0)), 0);
}

// Root users have full access. Owner holds every right. Everyone else needs every bit asked for.
export function hasRight(user, bit) {
  if (!user) return false;
  if (user.isRoot) return true;
  const rights = Number(user.rights || 0);
  if (rights & Rights.Owner) return true;
  return bit !== 0 && (rights & bit) === bit;
}

export function hasAnyRight(user, bits) {
  return bits.some((bit) => hasRight(user, bit));
}
