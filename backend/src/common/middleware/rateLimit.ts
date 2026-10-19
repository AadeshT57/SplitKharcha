import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';

// In-memory store: correct for a single API instance. Use a shared store (e.g. Redis) before scaling out.
export const rateLimitConfig = { enabled: env.RATE_LIMIT_ENABLED };

const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown');

function emailKey(req: Request): string {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `email:${email}` : `ip:${ipKey(req)}`;
}

function limiter(name: string, windowMs: number, limit: number, keyGenerator: (req: Request) => string) {
  return rateLimit({
    windowMs,
    limit,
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
  global: limiter('global', 15 * MINUTE, 600, ipKey),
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
