import type { CookieOptions, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { User } from '@prisma/client';
import { config } from '../../config';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../middleware/auth';

// SameSite=None so the checkout widget (embedded on merchant sites) can send the session.
// Planned weakness V13 (CSRF) depends on this; Secure is required by browsers for None.
const cookieBase: CookieOptions = { httpOnly: true, secure: true, sameSite: 'none', path: '/' };

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export function issueTokens(user: Pick<User, 'id' | 'role' | 'phone'>): TokenPair {
  const signOpts = { subject: String(user.id), issuer: config.jwtIssuer, audience: config.jwtAudience, algorithm: 'HS256' } as const;
  // No role claim: authorisation always reads the role from the database (middleware/auth.ts).
  const accessToken = jwt.sign({}, config.jwtSecret, { ...signOpts, expiresIn: config.accessTokenTtl as SignOptions['expiresIn'] });
  // VULN: V02 — self-contained refresh JWT with no server-side record (no jti store,
  // rotation or revocation). Logout and password change cannot invalidate it.
  const refreshToken = jwt.sign({ typ: 'refresh' }, config.jwtSecret, { ...signOpts, expiresIn: config.refreshTokenTtl as SignOptions['expiresIn'] });
  return { accessToken, refreshToken };
}

export function setSessionCookies(res: Response, tokens: TokenPair): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...cookieBase, maxAge: 15 * 60 * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...cookieBase, maxAge: 30 * 24 * 3600 * 1000 });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, cookieBase);
  res.clearCookie(REFRESH_COOKIE, cookieBase);
}
