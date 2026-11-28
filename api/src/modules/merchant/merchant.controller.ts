import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { idParam, notFound } from '../../lib/http';
import { requireRole } from '../../middleware/rbac';
import { payoutRouter } from './payout.controller';
import { refundPayment } from './refund.service';

export const merchantRouter = Router();
merchantRouter.use(requireRole('merchant'));
merchantRouter.use(payoutRouter);

async function myMerchant(userId: number) {
  const m = await prisma.merchantProfile.findUnique({ where: { userId }, include: { user: { include: { wallet: true } } } });
  if (!m) throw notFound('Merchant profile not found');
  return m;
}

merchantRouter.get('/profile', async (req, res) => {
  const { user, ...merchant } = await myMerchant(req.user!.id);
  res.json({ merchant, balance: user.wallet?.balance ?? '0' });
});

const money = z.coerce.number().positive().max(10_000_000).refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'At most two decimal places');

const linkSchema = z.object({ amount: money, description: z.string().trim().min(3).max(120) });

merchantRouter.post('/payment-links', async (req, res) => {
  const m = await myMerchant(req.user!.id);
  const body = linkSchema.parse(req.body);
  const link = await prisma.paymentLink.create({
    data: { merchantId: m.id, code: randomBytes(6).toString('base64url'), amount: new Prisma.Decimal(body.amount.toFixed(2)), description: body.description },
  });
  await audit(req, 'PAYMENT_LINK_CREATED', { targetType: 'payment_link', targetId: link.id });
  res.status(201).json({ link });
});

merchantRouter.get('/payment-links', async (req, res) => {
  const m = await myMerchant(req.user!.id);
  const links = await prisma.paymentLink.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { payments: true } } } });
  res.json({ links });
});

merchantRouter.get('/payments', async (req, res) => {
  const m = await myMerchant(req.user!.id);
  const payments = await prisma.payment.findMany({
    where: { merchantId: m.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { link: { select: { code: true, description: true } }, refunds: true, transfer: { select: { senderWallet: { select: { user: { select: { fullName: true } } } } } } },
  });
  res.json({ payments });
});

const refundSchema = z.object({ amount: money, reason: z.string().trim().max(200).optional() });

merchantRouter.post('/payments/:id/refunds', async (req, res) => {
  const m = await myMerchant(req.user!.id);
  const id = idParam(req);
  const body = refundSchema.parse(req.body);
  const result = await refundPayment(m.id, id, new Prisma.Decimal(body.amount.toFixed(2)), body.reason);
  await audit(req, 'PAYMENT_REFUNDED', { targetType: 'payment', targetId: id, metadata: { amount: body.amount.toFixed(2), refundedTotal: result.payment.refundedAmount.toFixed(2) } });
  res.status(201).json(result);
});

// Settlement report: what will be paid at the next run, and past payouts.
merchantRouter.get('/settlements', async (req, res) => {
  const m = await myMerchant(req.user!.id);
  const payouts = await prisma.payout.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: 'desc' }, take: 30 });
  res.json({ pending: { amount: m.user.wallet?.balance ?? '0', iban: m.payoutIban }, payouts });
});
