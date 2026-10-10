import { logger } from '../lib/logger.js';
import { runRecurringExpenses } from '../modules/recurring/recurring.service.js';
import { runSecurityAlerts } from './securityAlerts.js';
import { runWeeklySummaries } from './weeklySummary.js';

const MINUTE = 60 * 1000;

export const JOBS = {
  recurringExpenses: { everyMs: 15 * MINUTE, run: () => runRecurringExpenses() },
  securityAlerts: { everyMs: 5 * MINUTE, run: () => runSecurityAlerts() },
  weeklySummaries: { everyMs: 60 * MINUTE, run: () => runWeeklySummaries() },
} as const;

export type JobName = keyof typeof JOBS;

const running = new Set<JobName>();

export async function runJob(name: JobName): Promise<void> {
  if (running.has(name)) return;
  running.add(name);
  const started = Date.now();
  try {
    const result = await JOBS[name].run();
    logger.info({ job: name, ms: Date.now() - started, result }, 'Job finished');
  } catch (err) {
    logger.error({ err, job: name }, 'Job failed');
  } finally {
    running.delete(name);
  }
}

/**
 * In-process scheduler. Free hosting tiers may sleep the server, so every job catches up on
 * whatever is due when it next runs; `npm run jobs:run` can also be triggered by an external cron.
 */
export function startScheduler(): () => void {
  const timers = (Object.keys(JOBS) as JobName[]).map((name) => {
    setTimeout(() => void runJob(name), 10_000).unref();
    return setInterval(() => void runJob(name), JOBS[name].everyMs);
  });
  for (const t of timers) t.unref();
  return () => timers.forEach(clearInterval);
}
