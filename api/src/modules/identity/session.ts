import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { User } from '@prisma/client';
import { config } from '../../config';
import { redis } from '../../redis';
import { HttpError } from '../../lib/http';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../middleware/auth';

// Lax: sent on top-level navigation to Finora (links from merchant sites still land signed in),
// never on cross-site POSTs, iframes or fetches.
const cookieBase: CookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };

const REFRESH_TTL_S = 30 * 24 * 3600;
const sessKey = (sid: string) => `sess:${sid}`;
const userSessKey = (userId: number) => `usess:${userId}`;
const rtKey = (hash: string) => `rt:${hash}`;
const rtUsedKey = (hash: string) => `rtused:${hash}`;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * Server-side sessions (fix for V02).
 *
 * A session id (sid) names one login on one device. The access JWT carries the sid and is only
 * accepted while `sess:<sid>` exists. The refresh token is 32 random bytes; Redis stores only its
 * SHA-256. Every refresh rotates it; presenting an already-rotated token is treated as theft and
 * ends the whole session. Logout ends the session; a password reset or freeze ends all of them.
 */
function signAccess(userId: number, sid: string): string {
  return jwt.sign({ sid }, config.jwtSecret, {
    subject: String(userId),
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    algorithm: 'HS256',
    expiresIn: config.accessTokenTtl as SignOptions['expiresIn'],
  });
}

async function newRefresh(sid: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await redis.set(rtKey(sha256(token)), sid, 'EX', REFRESH_TTL_S);
  return token;
}

export async function createSession(user: Pick<User, 'id'>): Promise<TokenPair> {
  const sid = randomUUID();
  await redis.multi().set(sessKey(sid), String(user.id), 'EX', REFRESH_TTL_S).sadd(userSessKey(user.id), sid).exec();
  return { accessToken: signAccess(user.id, sid), refreshToken: await newRefresh(sid) };
}

/** True while the session behind an access token has not been ended. */
export async function sessionActive(sid: string | undefined, userId: number): Promise<boolean> {
  if (!sid) return false;
  return (await redis.get(sessKey(sid))) === String(userId);
}

export async function rotateRefresh(token: string): Promise<{ userId: number; tokens: TokenPair }> {
  const hash = sha256(token);
  const sid = await redis.getdel(rtKey(hash));
  if (!sid) {
    const stolenSid = await redis.get(rtUsedKey(hash));
    if (stolenSid) await endSession(stolenSid); // reuse of a rotated token: kill the family
    throw new HttpError(401, 'Invalid refresh token');
  }
  const userId = Number(await redis.get(sessKey(sid)));
  if (!userId) throw new HttpError(401, 'Invalid refresh token');
  await redis.set(rtUsedKey(hash), sid, 'EX', REFRESH_TTL_S);
  await redis.expire(sessKey(sid), REFRESH_TTL_S);
  return { userId, tokens: { accessToken: signAccess(userId, sid), refreshToken: await newRefresh(sid) } };
}

/** Session id behind a refresh token, without consuming it (used by logout). */
export async function sidForRefresh(token: string): Promise<string | null> {
  return redis.get(rtKey(sha256(token)));
}

export async function endSession(sid: string): Promise<void> {
  const userId = await redis.get(sessKey(sid));
  await redis.del(sessKey(sid));
  if (userId) await redis.srem(userSessKey(Number(userId)), sid);
}

export async function endAllSessions(userId: number): Promise<void> {
  const sids = await redis.smembers(userSessKey(userId));
  if (sids.length) await redis.del(...sids.map(sessKey));
  await redis.del(userSessKey(userId));
}

export function setSessionCookies(res: Response, tokens: TokenPair): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...cookieBase, maxAge: 15 * 60 * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...cookieBase, path: '/api/v1/auth', maxAge: REFRESH_TTL_S * 1000 });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, cookieBase);
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase, path: '/api/v1/auth' });
}
