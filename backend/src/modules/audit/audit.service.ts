import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma, type Tx } from '../../lib/prisma.js';

export const AuditActions = {
  USER_REGISTERED: 'USER_REGISTERED',
  EMAIL_VERIFIED: 'EMAIL_VERIFIED',
  LOGIN_SUCCEEDED: 'LOGIN_SUCCEEDED',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGIN_MFA_FAILED: 'LOGIN_MFA_FAILED',
  LOGOUT: 'LOGOUT',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  SESSION_REVOKED: 'SESSION_REVOKED',
  SESSIONS_REVOKED_ALL: 'SESSIONS_REVOKED_ALL',
  PROFILE_UPDATED: 'PROFILE_UPDATED',
  ADMIN_BOOTSTRAPPED: 'ADMIN_BOOTSTRAPPED',
  ADMIN_VIEWED_USER: 'ADMIN_VIEWED_USER',
  ADMIN_USER_SUSPENDED: 'ADMIN_USER_SUSPENDED',
  ADMIN_USER_REACTIVATED: 'ADMIN_USER_REACTIVATED',
  ADMIN_SETTINGS_UPDATED: 'ADMIN_SETTINGS_UPDATED',
  ADMIN_FINANCIAL_ACCESS: 'ADMIN_FINANCIAL_ACCESS',
  GROUP_CREATED: 'GROUP_CREATED',
  GROUP_UPDATED: 'GROUP_UPDATED',
  GROUP_ARCHIVED: 'GROUP_ARCHIVED',
  GROUP_RESTORED: 'GROUP_RESTORED',
  MEMBER_ADDED: 'MEMBER_ADDED',
  MEMBER_REMOVED: 'MEMBER_REMOVED',
  MEMBER_ROLE_CHANGED: 'MEMBER_ROLE_CHANGED',
  INVITATION_CREATED: 'INVITATION_CREATED',
  INVITATION_REVOKED: 'INVITATION_REVOKED',
  INVITATION_ACCEPTED: 'INVITATION_ACCEPTED',
  EXPENSE_CREATED: 'EXPENSE_CREATED',
  EXPENSE_UPDATED: 'EXPENSE_UPDATED',
  EXPENSE_DELETED: 'EXPENSE_DELETED',
  SETTLEMENT_RECORDED: 'SETTLEMENT_RECORDED',
  SETTLEMENT_DELETED: 'SETTLEMENT_DELETED',
  ATTACHMENT_ADDED: 'ATTACHMENT_ADDED',
  ATTACHMENT_REMOVED: 'ATTACHMENT_REMOVED',
  COMMENT_ADDED: 'COMMENT_ADDED',
  COMMENT_DELETED: 'COMMENT_DELETED',
  RECURRING_CREATED: 'RECURRING_CREATED',
  RECURRING_UPDATED: 'RECURRING_UPDATED',
  RECURRING_DELETED: 'RECURRING_DELETED',
  RECURRING_PAUSED: 'RECURRING_PAUSED',
  RECURRING_EXPENSE_GENERATED: 'RECURRING_EXPENSE_GENERATED',
  REMINDER_SENT: 'REMINDER_SENT',
  GROUP_EXPORTED: 'GROUP_EXPORTED',
  PREFERENCES_UPDATED: 'PREFERENCES_UPDATED',
  ACCOUNT_DATA_EXPORTED: 'ACCOUNT_DATA_EXPORTED',
  ACCOUNT_DELETED: 'ACCOUNT_DELETED',
  GOOGLE_LOGIN: 'GOOGLE_LOGIN',
  GOOGLE_LINKED: 'GOOGLE_LINKED',
  GOOGLE_LOGIN_REJECTED: 'GOOGLE_LOGIN_REJECTED',
  ADMIN_ALERT_ACKNOWLEDGED: 'ADMIN_ALERT_ACKNOWLEDGED',
} as const;

/** Events shown in a group's activity feed. */
export const GROUP_ACTIVITY_ACTIONS: readonly AuditAction[] = [
  'GROUP_CREATED',
  'GROUP_UPDATED',
  'GROUP_ARCHIVED',
  'GROUP_RESTORED',
  'MEMBER_ADDED',
  'MEMBER_REMOVED',
  'MEMBER_ROLE_CHANGED',
  'INVITATION_ACCEPTED',
  'EXPENSE_CREATED',
  'EXPENSE_UPDATED',
  'EXPENSE_DELETED',
  'SETTLEMENT_RECORDED',
  'SETTLEMENT_DELETED',
  'ATTACHMENT_ADDED',
  'ATTACHMENT_REMOVED',
  'COMMENT_ADDED',
  'RECURRING_CREATED',
  'RECURRING_UPDATED',
  'RECURRING_DELETED',
  'RECURRING_PAUSED',
  'RECURRING_EXPENSE_GENERATED',
];

export type AuditAction = (typeof AuditActions)[keyof typeof AuditActions];

export type AuditEntry = {
  action: AuditAction;
  actorId?: string | null;
  targetId?: string | null;
  entityType?: string;
  entityId?: string;
  /** Group the event belongs to (feeds the group activity feed). */
  groupId?: string;
  /**
   * Must never contain passwords, tokens, session identifiers or financial details
   * (amounts, expense descriptions): administrators can read audit logs.
   */
  metadata?: Prisma.InputJsonObject;
  req?: Request;
};

export async function audit(entry: AuditEntry, db: Tx | typeof prisma = prisma): Promise<void> {
  const metadataGroupId = typeof entry.metadata?.['groupId'] === 'string' ? entry.metadata['groupId'] : undefined;
  const groupId = entry.groupId ?? metadataGroupId ?? (entry.entityType === 'group' ? entry.entityId : undefined);
  await db.auditLog.create({
    data: {
      action: entry.action,
      actorId: entry.actorId ?? null,
      targetId: entry.targetId ?? null,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      groupId: groupId ?? null,
      ipAddress: entry.req?.ip ?? null,
      ...(entry.metadata ? { metadata: entry.metadata } : {}),
    },
  });
}
