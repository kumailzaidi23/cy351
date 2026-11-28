import { redis } from '../redis';
import { HttpError } from './http';

/**
 * Fixed-window counter in Redis. Throws 429 once `limit` hits are recorded for `key` within
 * `windowS` seconds. Shared by login, OTP confirmation, recipient lookup and password reset.
 */
export async function hit(key: string, limit: number, windowS: number, message = 'Too many attempts. Try again later.') {
  const k = `rl:${key}`;
  const [[, count]] = (await redis.multi().incr(k).expire(k, windowS, 'NX').exec()) as [[null, number]];
  if (count > limit) throw new HttpError(429, message);
}

export async function clear(key: string) {
  await redis.del(`rl:${key}`);
}
