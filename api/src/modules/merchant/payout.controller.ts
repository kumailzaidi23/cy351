import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';

export const payoutRouter = Router();

const ibanSchema = z.object({
  payoutIban: z.string().trim().toUpperCase().regex(/^PK\d{2}[A-Z]{4}\d{16}$/, 'IBAN must look like PK36SCBL0000001123456702'),
});

/**
 * Changes where the daily settlement is paid.
 *
 * VULN: V13 — CSRF. The session cookie is SameSite=None (session.ts), the app accepts
 * form-encoded bodies and lets `_method=PUT` override a POST (app.ts), and there is no CSRF
 * token, re-authentication or e-mail confirmation. An auto-submitting form on any website
 * changes a logged-in merchant's payout IBAN.
 */
payoutRouter.put('/payout-account', async (req, res) => {
  const { payoutIban } = ibanSchema.parse(req.body);
  const before = await prisma.merchantProfile.findUniqueOrThrow({ where: { userId: req.user!.id } });
  const merchant = await prisma.merchantProfile.update({ where: { userId: req.user!.id }, data: { payoutIban } });
  await audit(req, 'PAYOUT_IBAN_CHANGED', {
    targetType: 'merchant',
    targetId: merchant.id,
    metadata: { from: before.payoutIban, to: payoutIban, contentType: req.get('content-type') ?? null, origin: req.get('origin') ?? null },
  });
  res.json({ merchant });
});