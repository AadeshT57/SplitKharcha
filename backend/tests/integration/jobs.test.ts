import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { prisma } from '../../src/lib/prisma.js';
import { app, resetDatabase } from '../helpers.js';

const TOKEN = 'test-job-trigger-token-0123456789abcdef';
const original = env.JOBS_TRIGGER_TOKEN;

beforeEach(async () => {
  await resetDatabase();
  env.JOBS_TRIGGER_TOKEN = TOKEN;
});
afterEach(() => {
  env.JOBS_TRIGGER_TOKEN = original;
});
afterAll(() => prisma.$disconnect());

describe('external job trigger', () => {
  it('runs the requested jobs with a valid bearer token, without cookies or CSRF', async () => {
    const res = await request(app)
      .post('/api/internal/jobs/run')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ jobs: ['recurringExpenses', 'securityAlerts'] })
      .expect(200);
    expect(res.body.results).toEqual({ recurringExpenses: 'ok', securityAlerts: 'ok' });
  });

  it('runs every job when none are named', async () => {
    const res = await request(app).post('/api/internal/jobs/run').set('Authorization', `Bearer ${TOKEN}`).expect(200);
    expect(Object.keys(res.body.results).sort()).toEqual(['rateLimitCleanup', 'recurringExpenses', 'securityAlerts', 'weeklySummaries']);
  });

  it('rejects missing, wrong or non-bearer credentials', async () => {
    await request(app).post('/api/internal/jobs/run').expect(401);
    await request(app).post('/api/internal/jobs/run').set('Authorization', `Bearer ${TOKEN}x`).expect(401);
    await request(app).post('/api/internal/jobs/run').set('Authorization', TOKEN).expect(401);
  });

  it('rejects unknown job names', async () => {
    await request(app).post('/api/internal/jobs/run').set('Authorization', `Bearer ${TOKEN}`).send({ jobs: ['dropTables'] }).expect(400);
  });

  it('does not exist when no token is configured', async () => {
    env.JOBS_TRIGGER_TOKEN = undefined;
    await request(app).post('/api/internal/jobs/run').set('Authorization', `Bearer ${TOKEN}`).expect(404);
  });
});
