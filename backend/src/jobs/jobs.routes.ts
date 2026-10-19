import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { notFound, unauthorized } from '../common/errors.js';
import { limiters } from '../common/middleware/rateLimit.js';
import { parseBody } from '../common/validation.js';
import { hashToken, safeEqual } from '../lib/crypto.js';
import { type JobName, type JobOutcome, JOBS, runJob } from './scheduler.js';

/**
 * Machine-to-machine trigger for an external cron (GitHub Actions, cron-job.org, Render cron).
 * Authenticated by a bearer token from the environment, never by a user session, so it sits
 * outside the cookie/CSRF-protected API. Returns 404 when no token is configured.
 */
export const jobsRouter = Router();

const bodySchema = z.object({
  jobs: z.array(z.enum(Object.keys(JOBS) as [JobName, ...JobName[]])).min(1).optional(),
});

jobsRouter.post('/run', limiters.jobsTrigger, async (req, res) => {
  const expected = env.JOBS_TRIGGER_TOKEN;
  if (!expected) throw notFound();
  const header = req.get('authorization') ?? '';
  const presented = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  // Compare fixed-length digests so the check takes the same time whatever the input length.
  if (!presented || !safeEqual(hashToken(presented), hashToken(expected))) {
    throw unauthorized('Invalid job trigger token', 'INVALID_JOB_TOKEN');
  }

  const { jobs } = parseBody(bodySchema, req);
  const names = jobs ?? (Object.keys(JOBS) as JobName[]);
  const results: Partial<Record<JobName, JobOutcome>> = {};
  for (const name of names) results[name] = await runJob(name);
  const failed = Object.values(results).includes('failed');
  res.status(failed ? 500 : 200).json({ results });
});
