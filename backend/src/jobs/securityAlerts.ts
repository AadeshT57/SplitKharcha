import { Prisma, type AlertSeverity } from '@prisma/client';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { AuditActions } from '../modules/audit/audit.service.js';
import { emailService } from '../modules/email/email.service.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type Hit = {
  rule: string;
  severity: AlertSeverity;
  subject: string;
  windowMs: number;
  count: number;
  summary: string;
  details: Prisma.InputJsonObject;
};

/** Thresholds: chosen to catch brute force and misuse without paging admins for ordinary typos. */
export const ALERT_RULES = {
  FAILED_LOGINS_BY_IP: { threshold: 20, windowMs: HOUR, severity: 'MEDIUM' },
  FAILED_LOGINS_BY_ACCOUNT: { threshold: 10, windowMs: HOUR, severity: 'MEDIUM' },
  ADMIN_MFA_FAILURES: { threshold: 3, windowMs: HOUR, severity: 'HIGH' },
  FINANCIAL_ACCESS_VOLUME: { threshold: 3, windowMs: DAY, severity: 'HIGH' },
  PASSWORD_RESET_SPIKE: { threshold: 30, windowMs: HOUR, severity: 'MEDIUM' },
  MASS_SUSPENSIONS: { threshold: 5, windowMs: HOUR, severity: 'HIGH' },
} as const satisfies Record<string, { threshold: number; windowMs: number; severity: AlertSeverity }>;

type RuleName = keyof typeof ALERT_RULES;

async function countBy(field: 'ipAddress' | 'targetId' | 'actorId', action: string, rule: RuleName, now: Date) {
  const { threshold, windowMs } = ALERT_RULES[rule];
  const rows = await prisma.auditLog.groupBy({
    by: [field],
    where: { action, createdAt: { gte: new Date(now.getTime() - windowMs) }, [field]: { not: null } },
    _count: { _all: true },
  });
  return rows
    .map((r) => ({ key: (r as Record<string, unknown>)[field] as string, count: r._count._all }))
    .filter((r) => r.count >= threshold);
}

async function names(ids: string[]) {
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, role: true } });
  return new Map(users.map((u) => [u.id, u]));
}

export async function detectAlerts(now: Date = new Date()): Promise<Hit[]> {
  const hits: Hit[] = [];
  const hit = (rule: RuleName, subject: string, count: number, summary: string, details: Prisma.InputJsonObject) =>
    hits.push({ rule, severity: ALERT_RULES[rule].severity, subject, windowMs: ALERT_RULES[rule].windowMs, count, summary, details });

  for (const r of await countBy('ipAddress', AuditActions.LOGIN_FAILED, 'FAILED_LOGINS_BY_IP', now)) {
    hit('FAILED_LOGINS_BY_IP', r.key, r.count, `${r.count} failed logins from IP ${r.key} in the last hour`, { ipAddress: r.key, count: r.count });
  }

  const byAccount = await countBy('targetId', AuditActions.LOGIN_FAILED, 'FAILED_LOGINS_BY_ACCOUNT', now);
  const mfa = await countBy('targetId', AuditActions.LOGIN_MFA_FAILED, 'ADMIN_MFA_FAILURES', now);
  const access = await countBy('actorId', AuditActions.ADMIN_FINANCIAL_ACCESS, 'FINANCIAL_ACCESS_VOLUME', now);
  const suspensions = await countBy('actorId', AuditActions.ADMIN_USER_SUSPENDED, 'MASS_SUSPENSIONS', now);
  const users = await names([...byAccount, ...mfa, ...access, ...suspensions].map((r) => r.key));
  const label = (id: string) => users.get(id)?.email ?? 'an unknown account';

  for (const r of byAccount) {
    hit('FAILED_LOGINS_BY_ACCOUNT', r.key, r.count, `${r.count} failed logins for ${label(r.key)} in the last hour`, { userId: r.key, count: r.count });
  }
  for (const r of mfa) {
    hit('ADMIN_MFA_FAILURES', r.key, r.count, `${r.count} failed authenticator codes for administrator ${label(r.key)} in the last hour`, {
      userId: r.key,
      count: r.count,
    });
  }
  for (const r of access) {
    hit('FINANCIAL_ACCESS_VOLUME', r.key, r.count, `Administrator ${label(r.key)} opened customer financial records ${r.count} times in 24 hours`, {
      adminId: r.key,
      count: r.count,
    });
  }
  for (const r of suspensions) {
    hit('MASS_SUSPENSIONS', r.key, r.count, `Administrator ${label(r.key)} suspended ${r.count} accounts in the last hour`, {
      adminId: r.key,
      count: r.count,
    });
  }

  const resets = await prisma.auditLog.count({
    where: { action: AuditActions.PASSWORD_RESET_REQUESTED, createdAt: { gte: new Date(now.getTime() - ALERT_RULES.PASSWORD_RESET_SPIKE.windowMs) } },
  });
  if (resets >= ALERT_RULES.PASSWORD_RESET_SPIKE.threshold) {
    hit('PASSWORD_RESET_SPIKE', 'platform', resets, `${resets} password resets requested across the platform in the last hour`, { count: resets });
  }
  return hits;
}

/**
 * Evaluates every rule and records hits. One alert per rule, subject and time window: repeated runs
 * update the same alert. Administrators are emailed only when an alert is first raised.
 */
export async function runSecurityAlerts(now: Date = new Date()): Promise<{ raised: number; updated: number }> {
  const hits = await detectAlerts(now);
  let raised = 0;
  let updated = 0;
  const newlyRaised: Hit[] = [];

  for (const h of hits) {
    const bucket = Math.floor(now.getTime() / h.windowMs);
    const dedupeKey = `${h.rule}:${h.subject}:${bucket}`;
    const data = { occurrences: h.count, lastSeenAt: now, summary: h.summary, details: h.details };
    const existing = await prisma.securityAlert.findUnique({ where: { dedupeKey }, select: { id: true } });
    if (existing) {
      await prisma.securityAlert.update({ where: { id: existing.id }, data });
      updated += 1;
      continue;
    }
    try {
      await prisma.securityAlert.create({ data: { ...data, rule: h.rule, severity: h.severity, dedupeKey, firstSeenAt: now } });
      raised += 1;
      newlyRaised.push(h);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        await prisma.securityAlert.update({ where: { dedupeKey }, data });
        updated += 1;
      } else {
        throw err;
      }
    }
  }

  if (newlyRaised.length > 0) {
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { email: true } });
    for (const h of newlyRaised) {
      for (const a of admins) {
        await emailService.sendSecurityAlert(a.email, { summary: h.summary, severity: h.severity }).catch((err: unknown) => {
          logger.error({ err }, 'Security alert email failed');
        });
      }
    }
  }
  return { raised, updated };
}
