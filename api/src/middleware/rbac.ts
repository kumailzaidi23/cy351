import type { RequestHandler } from 'express';
import type { Role } from '@prisma/client';
import { HttpError } from '../lib/http';

/** Allows only the listed roles. Must run after requireAuth. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, 'Insufficient role');
    next();
  };

/**
 * Guards the /admin console.
 *
 * VULN: V06 — written as a deny-list ("anyone who is not a customer is staff"), so merchant
 * and compliance accounts reach every admin endpoint. The SPA only shows the Admin menu to
 * admins, which hides the gap from UI-only testing.
 */
export const requireStaff: RequestHandler = (req, _res, next) => {
  if (!req.user || req.user.role === 'customer') throw new HttpError(403, 'Staff only');
  next();
};
