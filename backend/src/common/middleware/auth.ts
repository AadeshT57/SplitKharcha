import type { GroupRole } from '@prisma/client';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { prisma } from '../../lib/prisma.js';
import {
  type AuthContext,
  SESSION_COOKIE,
  clearSessionCookie,
  resolveSession,
} from '../../modules/auth/session.service.js';
import { forbidden, notFound, unauthorized } from '../errors.js';
import {
  type AppPermission,
  type GroupPermission,
  groupRoleHasPermission,
  roleHasPermission,
} from '../permissions.js';
import { idParam } from '../validation.js';

export type GroupMembershipContext = { groupId: string; role: GroupRole; archived: boolean; currency: string };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      membership?: GroupMembershipContext;
    }
  }
}

/** Attaches req.auth when a valid session cookie is present. Never rejects on its own. */
export const authenticate: RequestHandler = async (req, res, next) => {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (!token) return next();
  const auth = await resolveSession(token);
  if (auth) {
    req.auth = auth;
  } else {
    clearSessionCookie(res);
  }
  next();
};

export function authOf(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

export function membershipOf(req: Request): GroupMembershipContext {
  if (!req.membership) throw forbidden();
  return req.membership;
}

/** Authenticated and not suspended/disabled. Status is read fresh from the DB on every request. */
export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.auth) return next(unauthorized());
  const { status } = req.auth.user;
  if (status === 'SUSPENDED' || status === 'DISABLED') {
    clearSessionCookie(res);
    return next(forbidden('This account is not active', 'ACCOUNT_INACTIVE'));
  }
  next();
};

/** Email verified and account active. */
export const requireActive: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(unauthorized());
  if (req.auth.user.status !== 'ACTIVE') {
    return next(forbidden('Verify your email address to continue', 'EMAIL_NOT_VERIFIED'));
  }
  next();
};

export function requirePermission(permission: AppPermission): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!roleHasPermission(req.auth.user.role, permission)) return next(forbidden());
    next();
  };
}

/**
 * Loads the caller's membership for :groupId. Non-members get 404 so that group IDs
 * cannot be probed. Membership is always read from the DB, so removal takes effect immediately.
 */
export const requireGroupMember: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  const auth = authOf(req);
  const parsed = idParam.safeParse(req.params['groupId']);
  if (!parsed.success) return next(notFound('Group not found'));

  const membership = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId: parsed.data, userId: auth.user.id } },
    select: { role: true, group: { select: { id: true, archivedAt: true, currency: true } } },
  });
  if (!membership) return next(notFound('Group not found'));

  req.membership = {
    groupId: membership.group.id,
    role: membership.role,
    archived: membership.group.archivedAt !== null,
    currency: membership.group.currency,
  };
  next();
};

export function requireGroupPermission(permission: GroupPermission): RequestHandler {
  return (req, _res, next) => {
    const membership = req.membership;
    if (!membership) return next(forbidden());
    if (!groupRoleHasPermission(membership.role, permission)) return next(forbidden());
    next();
  };
}

/** Archived groups are read-only. */
export const requireWritableGroup: RequestHandler = (req, _res, next) => {
  if (req.membership?.archived) {
    return next(forbidden('This group is archived. Restore it to make changes.', 'GROUP_ARCHIVED'));
  }
  next();
};
