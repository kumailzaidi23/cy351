import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { prisma } from '../db';
import { HttpError } from '../lib/http';
import { sessionActive } from '../modules/identity/session';

export const ACCESS_COOKIE = 'kp_at';
export const REFRESH_COOKIE = 'kp_rt';

interface AccessClaims {
  sub: string;
  sid?: string;
  typ?: string;
}

/** Verifies an access token: HS256 only, issuer and audience pinned. Throws on any failure. */
export function verifyAccess(token: string): AccessClaims {
  const claims = jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  }) as AccessClaims;
  if (claims.typ === 'refresh') throw new Error('refresh token used as access token');
  return claims;
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  // `Authorization: Bearer` for API clients, otherwise the SPA's httpOnly cookie.
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : req.cookies?.[ACCESS_COOKIE];
  if (!token) throw new HttpError(401, 'Authentication required');
  let claims: AccessClaims;
  try {
    claims = verifyAccess(token);
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }
  // Role and status come from the database on every request, so a demotion or freeze takes
  // effect immediately and the token carries no authority of its own.
  const user = await prisma.user.findUnique({ where: { id: Number(claims.sub) }, select: { id: true, role: true, phone: true, status: true } });
  if (!user) throw new HttpError(401, 'Invalid or expired token');
  // The login session must still exist: logout, password reset and freeze end it (V02).
  if (!(await sessionActive(claims.sid, user.id))) throw new HttpError(401, 'Session ended. Please sign in again.');
  if (user.status === 'FROZEN') throw new HttpError(403, 'Account is frozen. Contact support.');
  req.user = { id: user.id, role: user.role, phone: user.phone };
  next();
};
