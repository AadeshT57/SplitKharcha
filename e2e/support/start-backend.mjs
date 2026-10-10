// Migrates and empties the E2E database, loads the demo seed, then runs the API. Started by Playwright's
// webServer, which supplies the environment (see backendEnv in env.ts).
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'backend');
const dbName = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/none').pathname.slice(1);
if (!dbName.endsWith('_e2e')) {
  console.error(`Refusing to reset "${dbName}": run this through \`npm run test:e2e\`.`);
  process.exit(1);
}

function run(command) {
  const result = spawnSync(command, { cwd: backendDir, shell: true, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('npx prisma migrate deploy');
run('npx prisma db execute --schema prisma/schema.prisma --file ../e2e/support/truncate.sql');
run('npx tsx src/scripts/seed-demo.ts');

const server = spawn('npx tsx src/index.ts', { cwd: backendDir, shell: true, stdio: 'inherit' });
const stop = () => server.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => process.exit(code ?? 0));
