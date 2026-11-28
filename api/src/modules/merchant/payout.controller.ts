import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { HttpError } from '../../lib/http';
import { hit } from '../../lib/ratelimit';
import { sendMail } from '../../mailer';

export const payoutRouter = Router();

const ibanSchema = z.object({
  payoutIban: z.string().trim().toUpperCase().regex(/^PK\d{2}[A-Z]{4}\d{16}$/, 'IBAN must look like PK36SCBL0000001123456702'),
  currentPassword: z.string().min(1),
});

/**
 * Changes where the daily settlement is paid (fix for V13, payout-specific layer).
 * On top of the app-wide CSRF defences, this high-value change needs the current password,
 * and the merchant is e-mailed so an unexpected change is noticed before the next settlement.
 */
payoutRouter.put('/payout-account', async (req, res) => {
  const { payoutIban, currentPassword } = ibanSchema.parse(req.body);
  await hit(`iban:user:${req.user!.id}`, 5, 3600);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    await audit(req, 'PAYOUT_IBAN_CHANGE_DENIED', { targetType: 'user', targetId: user.id });
    throw new HttpError(403, 'Current password is incorrect');
  }
  const before = await prisma.merchantProfile.findUniqueOrThrow({ where: { userId: user.id } });
  const merchant = await prisma.merchantProfile.update({ where: { userId: user.id }, data: { payoutIban } });
  await sendMail(
    user.email,
    'Your Finora payout account was changed',
    `Settlements for ${merchant.businessName} will now be paid to ${payoutIban} (was ${before.payoutIban ?? 'not set'}).\nIf you did not make this change, contact Finora support immediately.`,
  ).catch((err) => console.error('IBAN notice mail failed', err));
  await audit(req, 'PAYOUT_IBAN_CHANGED', { targetType: 'merchant', targetId: merchant.id, metadata: { from: before.payoutIban, to: payoutIban } });
  res.json({ merchant });
});