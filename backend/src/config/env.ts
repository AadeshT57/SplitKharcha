import { z } from 'zod';
import { loadEnv } from './loadEnv.js';

export const loadedEnvFiles = loadEnv();

const booleanString = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    APP_URL: z.url(),
    CORS_ORIGINS: z
      .string()
      .min(1)
      .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean)),
    DATABASE_URL: z.string().min(1),
    SESSION_ABSOLUTE_TTL_HOURS: z.coerce.number().int().positive().default(168),
    SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(240),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    MFA_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'must be 32 bytes encoded as 64 hex characters'),
    ADMIN_MFA_REQUIRED: booleanString,
    RATE_LIMIT_ENABLED: booleanString,
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    EMAIL_FROM: z.string().min(1).default('SplitKharcha <no-reply@splitkharcha.local>'),
    // Used for calendar dates such as "today" for recurring expenses.
    APP_TIMEZONE: z
      .string()
      .default('Asia/Kolkata')
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'must be a valid IANA time zone'),
    // In-process scheduler for recurring expenses, weekly summaries and security alerts.
    JOBS_ENABLED: booleanString,
    // Bearer token for POST /api/internal/jobs/run (external cron). Unset = endpoint disabled.
    JOBS_TRIGGER_TOKEN: z.string().min(32, 'must be at least 32 characters').optional(),
    // Sign in with Google is enabled only when both are set.
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    // Daily reference rates used to pre-fill exchange rates; any provider with the same JSON shape works.
    FX_RATES_URL: z.url().default('https://open.er-api.com/v6/latest/USD'),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.NODE_ENV !== 'production') return;
    if (!cfg.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'SMTP is required in production' });
    }
    if (!cfg.APP_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'APP_URL must use HTTPS in production' });
    }
    if (!cfg.ADMIN_MFA_REQUIRED) {
      ctx.addIssue({ code: 'custom', path: ['ADMIN_MFA_REQUIRED'], message: 'Admin MFA cannot be disabled in production' });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${issues}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
