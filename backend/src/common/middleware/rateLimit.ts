import type { Request } from 'express';
import { type ClientRateLimitInfo, type Options, type Store, ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';

export const rateLimitConfig = { enabled: env.RATE_LIMIT_ENABLED };

/**
 * Counters in Postgres, shared by every API instance, so serverless copies cannot each grant a
 * fresh allowance. Timestamps are UTC to match Prisma's `timestamp(3)` columns.
 */
class PostgresStore implements Store {
  private windowMs = 60_000;

  init(options: Options) {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const rows = await prisma.$queryRaw<Array<{ hits: number; reset_at: Date }>>`
      INSERT INTO rate_limits (key, hits, reset_at)
      VALUES (${key}, 1, (now() AT TIME ZONE 'UTC') + ${this.windowMs}::int * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN rate_limits.reset_at <= (now() AT TIME ZONE 'UTC') THEN 1 ELSE rate_limits.hits + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= (now() AT TIME ZONE 'UTC') THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
      RETURNING hits, reset_at`;
    const row = rows[0]!;
    return { totalHits: row.hits, resetTime: row.reset_at };
  }

  async decrement(key: string) {
    await prisma.$executeRaw`UPDATE rate_limits SET hits = GREATEST(hits - 1, 0) WHERE key = ${key}`;
  }

  async resetKey(key: string) {
    await prisma.$executeRaw`DELETE FROM rate_limits WHERE key = ${key}`;
  }
}

/** Removes counters whose window has ended; run by the background jobs. */
export async function pruneRateLimits() {
  const removed = await prisma.$executeRaw`DELETE FROM rate_limits WHERE reset_at <= (now() AT TIME ZONE 'UTC')`;
  return { removed };
}

const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown');

function emailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `email:${email}` : `ip:${ipKey(req)}`;
}

function limiter(name: string, windowMs: number, limit: number, keyGenerator: (req: Request) => string, shared = true) {
  return rateLimit({
    windowMs,
    limit,
    ...(shared ? { store: new PostgresStore() } : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${name}:${keyGenerator(req)}`,
    skip: () => !rateLimitConfig.enabled,
    handler: (_req, res, _next, options) => {
      res.status(options.statusCode).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait and try again.' },
      });
    },
  });
}

const MINUTE = 60 * 1000;

export const limiters = {
  // Coarse flood guard on every request: kept per instance so ordinary requests skip a database write.
  global: limiter('global', 15 * MINUTE, 600, ipKey, false),
  loginByIp: limiter('login-ip', 15 * MINUTE, 20, ipKey),
  loginByEmail: limiter('login-email', 15 * MINUTE, 8, emailKey),
  register: limiter('register', 60 * MINUTE, 10, ipKey),
  recoveryByIp: limiter('recovery-ip', 60 * MINUTE, 10, ipKey),
  recoveryByEmail: limiter('recovery-email', 60 * MINUTE, 3, emailKey),
  tokenConsume: limiter('token', 15 * MINUTE, 20, ipKey),
  invitations: limiter('invite', 60 * MINUTE, 30, ipKey),
  sensitive: limiter('sensitive', 15 * MINUTE, 10, ipKey),
  uploads: limiter('uploads', 60 * MINUTE, 30, ipKey),
  comments: limiter('comments', 15 * MINUTE, 60, ipKey),
  reminders: limiter('reminders', 60 * MINUTE, 20, ipKey),
  exports: limiter('exports', 15 * MINUTE, 20, ipKey),
  oauth: limiter('oauth', 15 * MINUTE, 30, ipKey),
  jobsTrigger: limiter('jobs-trigger', 15 * MINUTE, 10, ipKey),
};
