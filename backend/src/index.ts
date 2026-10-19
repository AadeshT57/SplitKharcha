import { createApp } from './app.js';
import { env, loadedEnvFiles } from './config/env.js';
import { startScheduler } from './jobs/scheduler.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, settingsFrom: loadedEnvFiles }, 'SplitKharcha API listening');
});
const stopScheduler = env.JOBS_ENABLED ? startScheduler() : () => undefined;

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  stopScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
