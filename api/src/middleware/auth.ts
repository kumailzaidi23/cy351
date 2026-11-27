import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config';
import { HttpError } from '../lib/http';

export const ACCESS_COOKIE = 'kp_at';
export const REFRESH_COOKIE = 'kp_rt';

interface AccessClaims {
  sub: string;
  role: Role;
  phone?: string;
  typ?: string;
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  // `Authorization: Bearer` for API clients, otherwise the SPA's httpOnly cookie.
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : req.cookies?.[ACCESS_COOKIE];
  if (!token) throw new HttpError(401, 'Authentication required');
  try {
    // VULN: V01 — verified with the weak hard-coded secret and no pinned `algorithms` list.
    const claims = jwt.verify(token, config.jwtSecret) as AccessClaims;
    if (claims.typ === 'refresh') throw new Error('refresh token used as access token');
    // VULN: V01 — role is trusted from the token claim; the database is never consulted,
    // so a forged `role: "admin"` token (or a stale token after demotion) keeps its privileges.
    req.user = { id: Number(claims.sub), role: claims.role, phone: claims.phone };
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }
  next();
};
