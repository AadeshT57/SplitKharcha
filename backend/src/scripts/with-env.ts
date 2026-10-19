/**
 * Runs a command (e.g. the Prisma CLI) with the same settings file the API would use, so
 * `npm run db:migrate` on a laptop reads `.env.local` and never the production `.env`.
 *
 * Usage: tsx src/scripts/with-env.ts prisma migrate dev
 */
import { spawnSync } from 'node:child_process';
import { BACKEND_DIR, loadEnv } from '../config/loadEnv.js';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: with-env <command> [args...]');
  process.exit(2);
}

const files = loadEnv();
if (!process.env['DATABASE_URL']) {
  console.error(`DATABASE_URL is not set (read: ${files.join(', ') || 'no settings file'}). Add it to backend/.env.local.`);
  process.exit(1);
}
const db = new URL(process.env['DATABASE_URL']);
console.error(`Settings from ${files.join(' + ') || 'the environment'} · database "${db.pathname.slice(1)}" on ${db.hostname}`);

const result = spawnSync(command, args, { cwd: BACKEND_DIR, stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
process.exit(result.status ?? 1);
