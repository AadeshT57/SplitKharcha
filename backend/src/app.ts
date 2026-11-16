import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { authenticate, requireActive, requireAuth, requirePermission } from './common/middleware/auth.js';
import { csrfProtection } from './common/middleware/csrf.js';
import { errorHandler, notFoundHandler } from './common/middleware/errorHandler.js';
import { limiters } from './common/middleware/rateLimit.js';
import { jobsRouter } from './jobs/jobs.routes.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { accountRouter } from './modules/account/account.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { googleEnabled, googleRouter } from './modules/auth/google.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { fxRouter } from './modules/fx/fx.routes.js';
import { groupsRouter } from './modules/groups/groups.routes.js';
import { peopleRouter } from './modules/people/people.routes.js';
import { inboxRouter } from './modules/inbox/inbox.routes.js';
import { invitationsRouter } from './modules/invitations/invitations.routes.js';
import { getSettings } from './modules/settings/settings.service.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      serializers: {
        // Strip query strings: they may carry search terms or other user input.
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, path: req.url.split('?')[0] }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true, allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key', 'X-File-Name'] }));
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // ── Health (unauthenticated, for load balancers and uptime monitors) ──
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/api/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'down' });
    }
  });

  // ── Internal machine-to-machine endpoints (bearer token, no cookies) ──
  app.use('/api/internal/jobs', jobsRouter);

  // ── Versioned API ──
  const v1 = Router();
  v1.use(limiters.global);
  v1.use(authenticate);
  v1.use(csrfProtection);

  v1.get('/public/settings', async (_req, res) => {
    const { registrationEnabled, announcement } = await getSettings();
    res.json({ registrationEnabled, announcement, googleEnabled: googleEnabled() });
  });

  v1.use('/auth/google', googleRouter);
  v1.use('/auth', authRouter);
  v1.use('/account', accountRouter);

  // Customer area: role permission + verified email, then per-group membership checks inside.
  const customer = [requireAuth, requireActive, requirePermission('groups.use')];
  v1.use('/dashboard', ...customer, dashboardRouter);
  v1.use('/invitations', ...customer, invitationsRouter);
  v1.use('/groups', ...customer, groupsRouter);
  v1.use('/people', ...customer, peopleRouter);
  v1.use('/inbox', ...customer, inboxRouter);
  v1.use('/fx', ...customer, fxRouter);

  // Admin area: every route additionally checks its own specific permission.
  v1.use('/admin', requireAuth, requireActive, requirePermission('admin.dashboard.view'), adminRouter);

  app.use('/api/v1', v1);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
