import type { RequestHandler } from 'express';
import type { Role } from '@prisma/client';
import { HttpError } from '../lib/http';

/**
 * Allows only the listed roles (deny by default). Must run after requireAuth.
 * Every role-restricted router uses this; there is no "staff" shortcut (fix for V06).
 */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, 'Insufficient role');
    next();
  };
