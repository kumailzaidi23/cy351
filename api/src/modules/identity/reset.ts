import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../db';
import { config } from '../../config';
import { redis } from '../../redis';
import { sendMail } from '../../mailer';
import { audit } from '../../lib/audit';
import { HttpError } from '../../lib/http';
import { endAllSessions } from './session';
import { hit } from '../../lib/ratelimit';

export const resetRouter = Router();

const RESET_TTL_S = 15 * 60;
const resetKey = (token: string) => `pwreset:${createHash('sha256').update(token).digest('hex')}`;

/**
 * Password reset (fix for V03). The token is 32 random bytes; Redis stores only its SHA-256 with
 * a 15-minute TTL, and it is consumed atomically on use. The request endpoint answers the same
 * way whether or not the e-mail is registered, so it cannot be used to enumerate accounts.
 */
const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email() });
const GENERIC = { message: 'If an account uses this e-mail, a reset link has been sent' };

resetRouter.post('/forgot-password', async (req, res) => {
  const { email } = forgotSchema.parse(req.body);
  // Stops mail-bombing a victim and bulk probing (3 per e-mail, 20 per IP, per hour).
  await hit(`forgot:ip:${req.ip}`, 20, 3600);
  await hit(`forgot:email:${email}`, 3, 3600);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    const token = randomBytes(32).toString('base64url');
    await redis.set(resetKey(token), String(user.id), 'EX', RESET_TTL_S);
    const link = `${config.appOrigin}/reset-password?token=${token}`;
    await sendMail(user.email, 'Reset your Finora password', `Open this link within 15 minutes to choose a new password:\n\n${link}\n\nIf you did not ask for this, ignore this e-mail.`);
    await audit(req, 'PASSWORD_RESET_REQUESTED', { actorId: user.id, targetType: 'user', targetId: user.id });
  }
  res.json(GENERIC);
});

const resetSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(8).max(128) });

resetRouter.post('/reset-password', async (req, res) => {
  const { token, password } = resetSchema.parse(req.body);
  const userId = Number(await redis.getdel(resetKey(token)));
  if (!userId) throw new HttpError(400, 'This reset link is invalid or has expired');
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  // Signing out every device is the point of a reset after a suspected compromise.
  await endAllSessions(userId);
  await audit(req, 'PASSWORD_RESET', { actorId: userId, targetType: 'user', targetId: userId });
  res.json({ message: 'Password updated. You can sign in now.' });
});
