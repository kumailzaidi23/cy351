import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db';
import { config } from '../../config';
import { otpKey, redis } from '../../redis';
import { sendMail } from '../../mailer';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, forbidden, idParam, notFound } from '../../lib/http';
import { settleTransfer } from './settle.service';
import { needsReview } from './limits';
import { hit } from '../../lib/ratelimit';

export const transfersRouter = Router();

const partySelect = { select: { id: true, userId: true, user: { select: { fullName: true, phone: true } } } } as const;

const createSchema = z.object({
  recipientPhone: z.string().regex(/^03\d{9}$/),
  amount: z.coerce
    .number()
    .positive()
    .max(10_000_000)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'At most two decimal places'),
  memo: z.string().trim().max(280).optional(),
});

/** Sum of today's outgoing transfers that have consumed (or will consume) the daily limit. */
async function spentToday(walletId: number): Promise<Prisma.Decimal> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const agg = await prisma.transfer.aggregate({
    where: { senderWalletId: walletId, createdAt: { gte: start }, status: { in: ['SETTLED', 'PENDING_REVIEW', 'APPROVED'] } },
    _sum: { amount: true },
  });
  return agg._sum.amount ?? new Prisma.Decimal(0);
}

transfersRouter.post('/transfers', async (req, res) => {
  const body = createSchema.parse(req.body);
  const amount = new Prisma.Decimal(body.amount.toFixed(2));

  const sender = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { wallet: true } });
  if (!sender?.wallet) throw notFound('Wallet not found');
  if (sender.status === 'FROZEN') throw forbidden('Account is frozen');

  const recipient = await prisma.user.findUnique({ where: { phone: body.recipientPhone }, include: { wallet: true } });
  if (!recipient?.wallet) throw notFound('No Finora account for this number');
  if (recipient.id === sender.id) throw badRequest('Cannot send money to yourself');
  if (recipient.status === 'FROZEN') throw badRequest('Recipient account cannot receive funds');

  const used = await spentToday(sender.wallet.id);
  if (used.plus(amount).greaterThan(sender.dailyLimit)) {
    throw new HttpError(422, `Daily limit of PKR ${sender.dailyLimit.toFixed(2)} exceeded`);
  }
  if (sender.wallet.balance.lessThan(amount)) throw new HttpError(422, 'Insufficient balance');

  const transfer = await prisma.transfer.create({
    data: {
      senderWalletId: sender.wallet.id,
      recipientWalletId: recipient.wallet.id,
      amount,
      memo: body.memo,
      status: 'PENDING_OTP',
    },
  });

  const otp = randomInt(0, 10_000).toString().padStart(4, '0');
  await redis.set(otpKey(transfer.id), otp, 'EX', config.otpTtlSeconds);
  try {
    await sendMail(
      sender.email,
      `Finora OTP for transfer #${transfer.id}`,
      `Your one-time code to send PKR ${amount.toFixed(2)} to ${recipient.fullName} is ${otp}. It expires in 5 minutes.`,
    );
  } catch (err) {
    console.error('OTP mail failed', err);
    throw new HttpError(502, 'Could not deliver OTP');
  }
  await audit(req, 'TRANSFER_INITIATED', {
    targetType: 'transfer',
    targetId: transfer.id,
    metadata: { amount: amount.toFixed(2), recipientId: recipient.id },
  });

  res.status(201).json({ transfer, recipient: { fullName: recipient.fullName }, otpSentTo: sender.email });
});

/** Loads a transfer the caller sent. Used by state-changing routes. */
async function ownSentTransfer(id: number, userId: number) {
  const t = await prisma.transfer.findUnique({ where: { id }, include: { senderWallet: true } });
  if (!t) throw notFound('Transfer not found');
  if (t.senderWallet.userId !== userId) throw notFound('Transfer not found');
  return t;
}

const confirmSchema = z.object({ otp: z.string().regex(/^\d{4}$/, 'OTP is 4 digits') });

// OTP guessing (fix for V04): five wrong codes cancel the transfer and burn the OTP, so at most
// 5 of the 10,000 codes can ever be tried; a per-user limit also slows scripted confirmation.
const MAX_OTP_FAILURES = 5;

transfersRouter.post('/transfers/:id/confirm', async (req, res) => {
  const id = idParam(req);
  const { otp } = confirmSchema.parse(req.body);
  await hit(`otp:user:${req.user!.id}`, 30, 300);
  const t = await ownSentTransfer(id, req.user!.id);
  if (t.status !== 'PENDING_OTP') throw new HttpError(409, `Transfer is ${t.status}`);

  const expected = await redis.get(otpKey(id));
  if (!expected) throw new HttpError(410, 'OTP expired. Start a new transfer.');
  if (otp !== expected) {
    const failures = await redis.incr(`otpfail:${id}`);
    await redis.expire(`otpfail:${id}`, config.otpTtlSeconds);
    await audit(req, 'TRANSFER_OTP_FAILED', { targetType: 'transfer', targetId: id, metadata: { failures } });
    if (failures >= MAX_OTP_FAILURES) {
      await redis.del(otpKey(id));
      await prisma.transfer.updateMany({ where: { id, status: 'PENDING_OTP' }, data: { status: 'CANCELLED' } });
      await audit(req, 'TRANSFER_CANCELLED_OTP_LOCKOUT', { targetType: 'transfer', targetId: id });
      throw new HttpError(423, 'Too many incorrect codes. This transfer was cancelled; start a new one.');
    }
    throw badRequest(`Incorrect OTP. ${MAX_OTP_FAILURES - failures} attempt(s) left.`);
  }

  if (needsReview(t.amount)) {
    const held = await prisma.transfer.update({ where: { id }, data: { status: 'PENDING_REVIEW' } });
    await redis.del(otpKey(id));
    await audit(req, 'TRANSFER_HELD_FOR_REVIEW', { targetType: 'transfer', targetId: id, metadata: { amount: t.amount.toFixed(2) } });
    res.json({ transfer: held });
    return;
  }

  const settled = await settleTransfer(id, 'PENDING_OTP');
  await redis.del(otpKey(id));
  await audit(req, 'TRANSFER_SETTLED', { targetType: 'transfer', targetId: id, metadata: { amount: t.amount.toFixed(2) } });
  res.json({ transfer: settled });
});

transfersRouter.post('/transfers/:id/cancel', async (req, res) => {
  const id = idParam(req);
  const t = await ownSentTransfer(id, req.user!.id);
  if (t.status !== 'PENDING_OTP') throw new HttpError(409, `Transfer is ${t.status}`);
  const cancelled = await prisma.transfer.update({ where: { id }, data: { status: 'CANCELLED' } });
  await redis.del(otpKey(id));
  await audit(req, 'TRANSFER_CANCELLED', { targetType: 'transfer', targetId: id });
  res.json({ transfer: cancelled });
});

const disputeSchema = z.object({ reason: z.string().trim().min(5).max(500) });

// Sender reports a settled P2P transfer (wrong number, fraud). Compliance may then reverse it.
transfersRouter.post('/transfers/:id/dispute', async (req, res) => {
  const id = idParam(req);
  const { reason } = disputeSchema.parse(req.body);
  const t = await ownSentTransfer(id, req.user!.id);
  if (t.status !== 'SETTLED' || t.kind !== 'P2P') throw new HttpError(409, 'Only settled transfers can be disputed');
  const disputed = await prisma.transfer.update({ where: { id }, data: { status: 'DISPUTED', disputeReason: reason } });
  await audit(req, 'TRANSFER_DISPUTED', { targetType: 'transfer', targetId: id, metadata: { reason } });
  res.json({ transfer: disputed });
});

transfersRouter.get('/transfers', async (req, res) => {
  const wallet = await prisma.wallet.findUnique({ where: { userId: req.user!.id } });
  if (!wallet) throw notFound('Wallet not found');
  const transfers = await prisma.transfer.findMany({
    where: { OR: [{ senderWalletId: wallet.id }, { recipientWalletId: wallet.id }] },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { senderWallet: partySelect, recipientWallet: partySelect },
  });
  res.json({ transfers });
});

transfersRouter.get('/transfers/:id', async (req, res) => {
  const id = idParam(req);
  const t = await prisma.transfer.findUnique({
    where: { id },
    include: { senderWallet: partySelect, recipientWallet: partySelect },
  });
  // Ownership enforced here (contrast with GET /transactions/:id, V05).
  if (!t || (t.senderWallet.userId !== req.user!.id && t.recipientWallet.userId !== req.user!.id)) {
    throw notFound('Transfer not found');
  }
  res.json({ transfer: t });
});
