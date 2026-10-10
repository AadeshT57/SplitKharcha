import { execSync } from 'node:child_process';
import dotenv from 'dotenv';

export default function setup() {
  dotenv.config({ path: '.env.test', override: true, quiet: true });
  const url = process.env['DATABASE_URL'] ?? '';
  if (!url || !new URL(url).pathname.endsWith('_test')) {
    throw new Error('Refusing to run tests: DATABASE_URL must point to a database whose name ends in "_test".');
  }
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
}
