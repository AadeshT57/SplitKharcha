import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { authOf, requirePermission } from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { idParam, isoDateSchema, paginationSchema, param, parseBody, parseQuery } from '../../common/validation.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { revokeUserSessions } from '../auth/session.service.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroup } from '../finance/balances.repository.js';
import { getSettings, settingsSchema, updateSettings } from '../settings/settings.service.js';
import { runSecurityAlerts } from '../../jobs/securityAlerts.js';

export const adminRouter = Router();

const DAY = 24 * 60 * 60 * 1000;
const startedAt = Date.now();

// Fields an administrator may see. Password hashes, MFA secrets and tokens are never selected.
const adminUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  mfaEnabledAt: true,
  lastLoginAt: true,
  createdAt: true,
  deletedAt: true,
} satisfies Prisma.UserSelect;

// ── Dashboard ─────────────────────────────────────────────────────────────────

adminRouter.get('/dashboard', requirePermission('admin.dashboard.view'), async (_req, res) => {
  const since30 = new Date(Date.now() - 30 * DAY);
  const since1 = new Date(Date.now() - DAY);
  const [byStatus, newUsers30d, groupsTotal, groupsActive, expenses30d, expensesTotal, settlementsTotal, activeSessions, failedLogins24h, recentUsers, openAlerts] =
    await Promise.all([
      prisma.user.groupBy({ by: ['status'], where: { role: 'CUSTOMER' }, _count: true }),
      prisma.user.count({ where: { role: 'CUSTOMER', createdAt: { gte: since30 } } }),
      prisma.group.count(),
      prisma.group.count({ where: { archivedAt: null } }),
      prisma.expense.count({ where: { createdAt: { gte: since30 } } }),
      prisma.expense.count(),
      prisma.settlement.count(),
      prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
      prisma.auditLog.count({ where: { action: { in: [AuditActions.LOGIN_FAILED, AuditActions.LOGIN_MFA_FAILED] }, createdAt: { gte: since1 } } }),
      prisma.user.findMany({ where: { role: 'CUSTOMER' }, select: adminUserSelect, orderBy: { createdAt: 'desc' }, take: 5 }),
      prisma.securityAlert.count({ where: { acknowledgedAt: null } }),
    ]);

  const statusCounts = Object.fromEntries(byStatus.map((s) => [s.status, s._count]));
  res.json({
    stats: {
      customers: {
        total: byStatus.reduce((acc, s) => acc + s._count, 0),
        active: statusCounts['ACTIVE'] ?? 0,
        pendingVerification: statusCounts['PENDING_VERIFICATION'] ?? 0,
        suspended: statusCounts['SUSPENDED'] ?? 0,
        newLast30Days: newUsers30d,
      },
      groups: { total: groupsTotal, active: groupsActive },
      expenses: { total: expensesTotal, last30Days: expenses30d },
      settlements: { total: settlementsTotal },
      security: { activeSessions, failedLoginsLast24h: failedLogins24h, openAlerts },
    },
    recentUsers,
  });
});

// ── Users ─────────────────────────────────────────────────────────────────────

const userListQuery = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DISABLED']).optional(),
  role: z.enum(['ADMIN', 'CUSTOMER']).optional(),
});

adminRouter.get('/users', requirePermission('admin.users.read'), async (req, res) => {
  const q = parseQuery(userListQuery, req);
  const where: Prisma.UserWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.role ? { role: q.role } : {}),
    ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] } : {}),
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { ...adminUserSelect, _count: { select: { groupMemberships: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  res.json({
    users: users.map(({ _count, ...u }) => ({ ...u, groupCount: _count.groupMemberships })),
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  });
});

adminRouter.get('/users/:userId', requirePermission('admin.users.read'), async (req, res) => {
  const auth = authOf(req);
  const userId = param(req, 'userId');
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...adminUserSelect,
      updatedAt: true,
      _count: { select: { groupMemberships: true, expensesCreated: true, settlementsCreated: true } },
      groupMemberships: {
        select: { role: true, joinedAt: true, group: { select: { id: true, name: true, archivedAt: true, _count: { select: { members: true } } } } },
        orderBy: { joinedAt: 'desc' },
        take: 50,
      },
    },
  });
  if (!user) throw notFound('User not found');

  const [activeSessions, securityEvents] = await Promise.all([
    prisma.session.count({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.auditLog.findMany({
      where: { OR: [{ targetId: userId }, { actorId: userId }] },
      select: { id: true, action: true, createdAt: true, ipAddress: true, metadata: true, actor: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 25,
    }),
  ]);

  await audit({ action: AuditActions.ADMIN_VIEWED_USER, actorId: auth.user.id, targetId: userId, req });

  const { _count, groupMemberships, ...profile } = user;
  res.json({
    user: {
      ...profile,
      counts: { groups: _count.groupMemberships, expensesCreated: _count.expensesCreated, settlementsRecorded: _count.settlementsCreated },
      activeSessions,
      // Group metadata only; expenses and balances require the exceptional-access workflow.
      groups: groupMemberships.map((m) => ({
        id: m.group.id,
        name: m.group.name,
        archived: m.group.archivedAt !== null,
        memberCount: m.group._count.members,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
    },
    securityEvents,
  });
});

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(500),
});

adminRouter.patch('/users/:userId/status', requirePermission('admin.users.manageStatus'), limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const userId = param(req, 'userId');
  const { status, reason } = parseBody(statusSchema, req);
  if (userId === auth.user.id) throw forbidden('You cannot change the status of your own account');

  const updated = await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true, emailVerifiedAt: true, deletedAt: true } });
    if (!target) throw notFound('User not found');
    if (target.role === 'ADMIN') throw forbidden('Administrator accounts cannot be changed from the portal');
    if (target.deletedAt) throw badRequest('ACCOUNT_DELETED', 'This account was deleted by its owner');

    if (status === 'SUSPENDED') {
      if (target.status === 'SUSPENDED') throw badRequest('NO_CHANGE', 'This account is already suspended');
      await tx.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } });
      const revoked = await revokeUserSessions(tx, userId);
      await audit({ action: AuditActions.ADMIN_USER_SUSPENDED, actorId: auth.user.id, targetId: userId, metadata: { reason, sessionsRevoked: revoked, previousStatus: target.status }, req }, tx);
    } else {
      if (target.status !== 'SUSPENDED') throw badRequest('NO_CHANGE', 'Only suspended accounts can be reactivated');
      // Reactivation restores the pre-verification state if the email was never verified.
      const restored = target.emailVerifiedAt ? 'ACTIVE' : 'PENDING_VERIFICATION';
      await tx.user.update({ where: { id: userId }, data: { status: restored } });
      await audit({ action: AuditActions.ADMIN_USER_REACTIVATED, actorId: auth.user.id, targetId: userId, metadata: { reason, newStatus: restored }, req }, tx);
    }
    return tx.user.findUniqueOrThrow({ where: { id: userId }, select: adminUserSelect });
  });

  res.json({ user: updated });
});

// ── Audit logs ────────────────────────────────────────────────────────────────

const auditQuery = paginationSchema.extend({
  action: z.string().trim().max(60).optional(),
  actorId: idParam.optional(),
  targetId: idParam.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

adminRouter.get('/audit-logs', requirePermission('admin.audit.read'), async (req, res) => {
  const q = parseQuery(auditQuery, req);
  const where: Prisma.AuditLogWhereInput = {
    ...(q.action ? { action: q.action } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.targetId ? { targetId: q.targetId } : {}),
    ...(q.from || q.to
      ? {
          createdAt: {
            ...(q.from ? { gte: new Date(`${q.from}T00:00:00.000Z`) } : {}),
            ...(q.to ? { lt: new Date(new Date(`${q.to}T00:00:00.000Z`).getTime() + DAY) } : {}),
          },
        }
      : {}),
  };
  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        ipAddress: true,
        createdAt: true,
        actor: { select: { id: true, name: true, email: true } },
        target: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({
    logs,
    actions: Object.values(AuditActions),
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  });
});

// ── Reports (aggregate counts only) ───────────────────────────────────────────

adminRouter.get('/reports', requirePermission('admin.reports.view'), async (_req, res) => {
  const since = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 11, 1));
  // Table names come only from this fixed union, never from user input.
  const monthly = (table: 'users' | 'groups' | 'expenses' | 'settlements') =>
    prisma.$queryRawUnsafe<Array<{ month: string; count: bigint }>>(
      `SELECT to_char(created_at, 'YYYY-MM') AS month, COUNT(*)::bigint AS count FROM ${table} WHERE created_at >= $1 GROUP BY 1 ORDER BY 1`,
      since,
    );
  const [signups, groups, expenses, settlements, topActions] = await Promise.all([
    monthly('users'),
    monthly('groups'),
    monthly('expenses'),
    monthly('settlements'),
    prisma.auditLog.groupBy({
      by: ['action'],
      where: { createdAt: { gte: new Date(Date.now() - 7 * DAY) } },
      _count: true,
      orderBy: { _count: { action: 'desc' } },
      take: 10,
    }),
  ]);

  const months: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    months.push(new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
  }
  const series = (rows: Array<{ month: string; count: bigint }>) => {
    const map = new Map(rows.map((r) => [r.month, Number(r.count)]));
    return months.map((m) => map.get(m) ?? 0);
  };

  res.json({
    months,
    series: { signups: series(signups), groups: series(groups), expenses: series(expenses), settlements: series(settlements) },
    activityLast7Days: topActions.map((a) => ({ action: a.action, count: a._count })),
  });
});

// ── Settings ──────────────────────────────────────────────────────────────────

adminRouter.get('/settings', requirePermission('admin.settings.manage'), async (_req, res) => {
  res.json({ settings: await getSettings() });
});

adminRouter.patch('/settings', requirePermission('admin.settings.manage'), async (req, res) => {
  const auth = authOf(req);
  const patch = parseBody(settingsSchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update'), req);
  const before = await getSettings();
  const settings = await updateSettings(patch, auth.user.id);
  await audit({
    action: AuditActions.ADMIN_SETTINGS_UPDATED,
    actorId: auth.user.id,
    metadata: { changes: Object.fromEntries(Object.keys(patch).map((k) => [k, { from: before[k as keyof typeof before], to: settings[k as keyof typeof settings] }])) },
    req,
  });
  res.json({ settings });
});

// ── Security alerts ───────────────────────────────────────────────────────────

const alertsQuery = paginationSchema.extend({ status: z.enum(['open', 'acknowledged', 'all']).default('open') });

adminRouter.get('/alerts', requirePermission('admin.alerts.manage'), async (req, res) => {
  const q = parseQuery(alertsQuery, req);
  const where: Prisma.SecurityAlertWhereInput =
    q.status === 'open' ? { acknowledgedAt: null } : q.status === 'acknowledged' ? { acknowledgedAt: { not: null } } : {};
  const [alerts, total, open] = await Promise.all([
    prisma.securityAlert.findMany({
      where,
      select: {
        id: true,
        rule: true,
        severity: true,
        summary: true,
        details: true,
        occurrences: true,
        firstSeenAt: true,
        lastSeenAt: true,
        acknowledgedAt: true,
        acknowledgedBy: { select: { id: true, name: true } },
      },
      orderBy: [{ lastSeenAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.securityAlert.count({ where }),
    prisma.securityAlert.count({ where: { acknowledgedAt: null } }),
  ]);
  res.json({
    alerts,
    openCount: open,
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  });
});

const acknowledgeSchema = z.object({ note: z.string().trim().max(500).optional() });

adminRouter.post('/alerts/:alertId/acknowledge', requirePermission('admin.alerts.manage'), async (req, res) => {
  const auth = authOf(req);
  const alertId = param(req, 'alertId');
  const { note } = parseBody(acknowledgeSchema, req);
  const result = await prisma.securityAlert.updateMany({
    where: { id: alertId, acknowledgedAt: null },
    data: { acknowledgedAt: new Date(), acknowledgedById: auth.user.id },
  });
  if (result.count === 0) throw notFound('Open alert not found');
  await audit({
    action: AuditActions.ADMIN_ALERT_ACKNOWLEDGED,
    actorId: auth.user.id,
    entityType: 'security_alert',
    entityId: alertId,
    ...(note ? { metadata: { note } } : {}),
    req,
  });
  res.status(204).end();
});

adminRouter.post('/alerts/scan', requirePermission('admin.alerts.manage'), limiters.sensitive, async (_req, res) => {
  res.json(await runSecurityAlerts());
});

// ── Operational health ────────────────────────────────────────────────────────

adminRouter.get('/health', requirePermission('admin.dashboard.view'), async (_req, res) => {
  const t0 = Date.now();
  let database: 'up' | 'down' = 'up';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }
  const memory = process.memoryUsage();
  res.json({
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    databaseLatencyMs: Date.now() - t0,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    memoryMb: { rss: Math.round(memory.rss / 1048576), heapUsed: Math.round(memory.heapUsed / 1048576) },
    nodeVersion: process.version,
  });
});

// ── Exceptional, audited access to a group's financial records ────────────────

const accessSchema = z.object({
  reason: z.string().trim().min(20, 'Describe the justification in at least 20 characters').max(1000),
  ticketReference: z.string().trim().max(100).optional(),
});

adminRouter.post(
  '/groups/:groupId/financial-access',
  requirePermission('admin.financial.exceptionalAccess'),
  limiters.sensitive,
  async (req, res) => {
    const auth = authOf(req);
    const groupId = param(req, 'groupId');
    const { reason, ticketReference } = parseBody(accessSchema, req);

    const group = await prisma.group.findUnique({
      where: { id: groupId },
      select: { id: true, name: true, archivedAt: true, createdAt: true, members: { select: { role: true, user: { select: { id: true, name: true } } } } },
    });
    if (!group) throw notFound('Group not found');

    // The audit record is written before any data is returned.
    await audit({
      action: AuditActions.ADMIN_FINANCIAL_ACCESS,
      actorId: auth.user.id,
      entityType: 'group',
      entityId: groupId,
      metadata: { reason, ...(ticketReference ? { ticketReference } : {}) },
      req,
    });

    const [balances, expenses, settlements] = await Promise.all([
      netBalancesForGroup(groupId),
      prisma.expense.findMany({
        where: { groupId },
        select: { id: true, description: true, amountPaise: true, expenseDate: true, splitType: true, paidBy: { select: { id: true, name: true } } },
        orderBy: { expenseDate: 'desc' },
        take: 100,
      }),
      prisma.settlement.findMany({
        where: { groupId },
        select: { id: true, amountPaise: true, settledOn: true, fromUser: { select: { id: true, name: true } }, toUser: { select: { id: true, name: true } } },
        orderBy: { settledOn: 'desc' },
        take: 100,
      }),
    ]);

    res.json({
      group: { id: group.id, name: group.name, archived: group.archivedAt !== null, createdAt: group.createdAt },
      members: group.members.map((m) => ({ ...m.user, role: m.role, netPaise: balances.get(m.user.id) ?? 0 })),
      suggestedTransfers: simplifyDebts(balances),
      expenses: expenses.map((e) => ({ ...e, expenseDate: e.expenseDate.toISOString().slice(0, 10) })),
      settlements: settlements.map((s) => ({ ...s, settledOn: s.settledOn.toISOString().slice(0, 10) })),
    });
  },
);
