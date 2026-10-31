import { pruneRateLimits } from '../common/middleware/rateLimit.js';
import { logger } from '../lib/logger.js';
import { runRecurringExpenses } from '../modules/recurring/recurring.service.js';
import { runSecurityAlerts } from './securityAlerts.js';
import { runWeeklySummaries } from './weeklySummary.js';

const MINUTE = 60 * 1000;

export const JOBS = {
  recurringExpenses: { everyMs: 15 * MINUTE, run: () => runRecurringExpenses() },
  securityAlerts: { everyMs: 5 * MINUTE, run: () => runSecurityAlerts() },
  weeklySummaries: { everyMs: 60 * MINUTE, run: () => runWeeklySummaries() },
  rateLimitCleanup: { everyMs: 60 * MINUTE, run: () => pruneRateLimits() },
} as const;

export type JobName = keyof typeof JOBS;

const running = new Set<JobName>();

export type JobOutcome = 'ok' | 'failed' | 'already-running';

export async function runJob(name: JobName): Promise<JobOutcome> {
  if (running.has(name)) return 'already-running';
  running.add(name);
  const started = Date.now();
  try {
    const result = await JOBS[name].run();
    logger.info({ job: name, ms: Date.now() - started, result }, 'Job finished');
    return 'ok';
  } catch (err) {
    logger.error({ err, job: name }, 'Job failed');
    return 'failed';
  } finally {
    running.delete(name);
  }
}

/**
 * In-process scheduler. Free hosting tiers may sleep the server, so every job catches up on
 * whatever is due when it next runs. An external cron can also call POST /api/internal/jobs/run
 * (see jobs.routes.ts), which wakes a sleeping server, or run `npm run jobs:run`.
 */
export function startScheduler(): () => void {
  const timers = (Object.keys(JOBS) as JobName[]).map((name) => {
    setTimeout(() => void runJob(name), 10_000).unref();
    return setInterval(() => void runJob(name), JOBS[name].everyMs);
  });
  for (const t of timers) t.unref();
  return () => timers.forEach(clearInterval);
}
