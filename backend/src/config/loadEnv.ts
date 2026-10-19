import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/** The backend folder, whether running from src/ (tsx) or dist/ (compiled). */
export const BACKEND_DIR = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Which settings files a process reads, in priority order:
 * - production: `.env` only;
 * - tests: `.env.test`, gaps filled from `.env.local` (never from the production `.env`);
 * - anything else (a developer machine): `.env.local` if it exists, otherwise `.env`.
 * `.env.local` is git-ignored and never deployed, so production hosts always fall through to `.env`.
 */
export function envFilesFor(nodeEnv: string | undefined, exists: (file: string) => boolean): string[] {
  if (nodeEnv === 'production') return ['.env'].filter(exists);
  if (nodeEnv === 'test') return ['.env.test', '.env.local'].filter(exists);
  return exists('.env.local') ? ['.env.local'] : ['.env'].filter(exists);
}

/** Loads the files for the current NODE_ENV. Variables already set in the real environment win over files. */
export function loadEnv(): string[] {
  const nodeEnv = process.env['NODE_ENV'];
  const files = envFilesFor(nodeEnv, (file) => existsSync(resolve(BACKEND_DIR, file)));
  for (const file of files) {
    // .env.test deliberately overrides the shell so a stray DATABASE_URL can't point tests at real data.
    dotenv.config({ path: resolve(BACKEND_DIR, file), quiet: true, override: file === '.env.test' });
  }
  return files;
}
