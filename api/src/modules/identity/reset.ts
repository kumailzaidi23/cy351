import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../db';
import { config } from '../../config';
import { sendMail } from '../../mailer';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../lib/http';

export const resetRouter = Router();

/**
 * VULN: V03 — the reset token is base64("<userId>:<epochMinutes>"). It is not random, not
 * stored, never expires and can be replayed. Anyone who knows a user's numeric id (leaked by
 * V09) can compute a valid token for any minute and reset that user's password.
 */
export function makeResetToken(userId: number, at = new Date()): string {
  return Buffer.from(`${userId}:${Math.floor(at.getTime() / 60_000)}`).toString('base64url');
}

function parseResetToken(token: string): number {
  const [id, minutes] = Buffer.from(token, 'base64url').toString('utf8').split(':');
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0 || !/^\d+$/.test(minutes ?? '')) throw badRequest('Invalid reset token');
  return userId;
}

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email() });

resetRouter.post('/forgot-password', async (req, res) => {
  const { email } = forgotSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  // VULN: V03 (enumeration) — tells the caller whether the e-mail is registered.
  if (!user) throw notFound('No Finora account uses this e-mail');
  const link = `${config.appOrigin}/reset-password?token=${makeResetToken(user.id)}`;
  await sendMail(user.email, 'Reset your Finora password', `Open this link to choose a new password:\n\n${link}\n`);
  await audit(req, 'PASSWORD_RESET_REQUESTED', { actorId: user.id, targetType: 'user', targetId: user.id });
  res.json({ message: 'Reset link sent' });
});

const resetSchema = z.object({ token: z.string().min(4).max(200), password: z.string().min(8).max(128) });

resetRouter.post('/reset-password', async (req, res) => {
  const { token, password } = resetSchema.parse(req.body);
  const userId = parseResetToken(token);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(400, 'Invalid reset token');
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  // VULN: V02 — existing refresh tokens survive the password change.
  await audit(req, 'PASSWORD_RESET', { actorId: userId, targetType: 'user', targetId: userId });
  res.json({ message: 'Password updated. You can sign in now.' });
});
