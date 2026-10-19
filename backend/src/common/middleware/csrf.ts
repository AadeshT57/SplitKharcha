import type { RequestHandler, Response } from 'express';
import { env, isProduction } from '../../config/env.js';
import { generateToken, safeEqual } from '../../lib/crypto.js';
import { forbidden } from '../errors.js';

// Double-submit cookie: the SPA reads this (non-HttpOnly) cookie and echoes it in X-CSRF-Token.
// A cross-site attacker can neither read the cookie nor set the custom header.
export const CSRF_COOKIE = isProduction ? '__Host-sk_csrf' : 'sk_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function issueCsrfToken(res: Response): string {
  const token = generateToken();
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: isProduction || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
  });
  return token;
}

export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin && !env.CORS_ORIGINS.includes(origin)) {
    return next(forbidden('Request origin is not allowed', 'CSRF_ORIGIN_REJECTED'));
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const headerToken = req.get(CSRF_HEADER);
  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) {
    return next(forbidden('Missing or invalid CSRF token', 'CSRF_TOKEN_INVALID'));
  }
  next();
};
