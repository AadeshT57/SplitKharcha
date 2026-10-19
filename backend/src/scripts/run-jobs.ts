// One-off run of all background jobs, for an external cron (e.g. a free cron service or CI schedule).
// Usage: npm run jobs:run -w @splitkharcha/backend [-- recurringExpenses securityAlerts weeklySummaries]
import { type JobName, JOBS, runJob } from '../jobs/scheduler.js';
import { prisma } from '../lib/prisma.js';

const requested = process.argv.slice(2) as JobName[];
const names = requested.length > 0 ? requested : (Object.keys(JOBS) as JobName[]);

for (const name of names) {
  if (!(name in JOBS)) {
    console.error(`Unknown job "${name}". Available: ${Object.keys(JOBS).join(', ')}`);
    process.exit(1);
  }
}
for (const name of names) await runJob(name);
await prisma.$disconnect();
