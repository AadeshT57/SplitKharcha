// Shared settings for the E2E run. Ports differ from `npm run dev` so both can run side by side.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(__dirname, '..', '..');
export const BACKEND_PORT = 3101;
export const FRONTEND_PORT = Number(process.env['E2E_FRONTEND_PORT'] ?? 5174);
export const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;
// A fixed, E2E-only TOTP secret for the seeded admin; it protects nothing outside the throwaway database.
export const ADMIN_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/**
 * E2E_DATABASE_URL wins; otherwise reuse the credentials from backend/.env.test with the
 * database renamed to splitkharcha_e2e. The run wipes this database on every start.
 */
export function e2eDatabaseUrl(): string {
  let url = process.env['E2E_DATABASE_URL'];
  if (!url) {
    const envTest = join(ROOT, 'backend', '.env.test');
    const line = existsSync(envTest) ? readFileSync(envTest, 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL=')) : undefined;
    if (!line) throw new Error('Set E2E_DATABASE_URL (or create backend/.env.test) so the E2E run knows which Postgres to use.');
    const parsed = new URL(line.slice('DATABASE_URL='.length).trim());
    parsed.pathname = '/splitkharcha_e2e';
    url = parsed.toString();
  }
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith('_e2e')) throw new Error(`Refusing to reset "${name}": the E2E database name must end with _e2e.`);
  return url;
}

/** Environment for the API under test: rate limits and background jobs off, no outbound email or Google. */
export function backendEnv(): Record<string, string> {
  return {
    NODE_ENV: 'development',
    PORT: String(BACKEND_PORT),
    LOG_LEVEL: 'warn',
    DATABASE_URL: e2eDatabaseUrl(),
    APP_URL: FRONTEND_URL,
    CORS_ORIGINS: FRONTEND_URL,
    MFA_ENCRYPTION_KEY: '00000000000000000000000000000000000000000000000000000000000000e2',
    ADMIN_MFA_REQUIRED: 'true',
    RATE_LIMIT_ENABLED: 'false',
    JOBS_ENABLED: 'false',
    SEED_ADMIN_TOTP_SECRET: ADMIN_TOTP_SECRET,
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    SMTP_HOST: '',
  };
}
