import type { AppRole, GroupRole } from '@prisma/client';

// Application-level permissions. Admin capabilities deliberately exclude customer financial data;
// the only path to it is the exceptional, reason-required, audited access endpoint.
export const APP_PERMISSIONS = {
  ADMIN: [
    'admin.dashboard.view',
    'admin.users.read',
    'admin.users.manageStatus',
    'admin.audit.read',
    'admin.reports.view',
    'admin.settings.manage',
    'admin.financial.exceptionalAccess',
    'admin.alerts.manage',
  ],
  CUSTOMER: ['groups.use', 'invitations.accept'],
} as const satisfies Record<AppRole, readonly string[]>;

export type AppPermission = (typeof APP_PERMISSIONS)[AppRole][number];

export function roleHasPermission(role: AppRole, permission: AppPermission): boolean {
  return (APP_PERMISSIONS[role] as readonly string[]).includes(permission);
}

// Group-level permissions, independent of the application role.
export const GROUP_PERMISSIONS = {
  OWNER: [
    'group.view',
    'group.update',
    'group.archive',
    'members.manage',
    'invitations.manage',
    'expense.create',
    'expense.manageAny',
    'settlement.create',
    'settlement.recordForOthers',
    'settlement.manageAny',
  ],
  MEMBER: ['group.view', 'expense.create', 'settlement.create'],
} as const satisfies Record<GroupRole, readonly string[]>;

export type GroupPermission = (typeof GROUP_PERMISSIONS)[GroupRole][number];

export function groupRoleHasPermission(role: GroupRole, permission: GroupPermission): boolean {
  return (GROUP_PERMISSIONS[role] as readonly string[]).includes(permission);
}
