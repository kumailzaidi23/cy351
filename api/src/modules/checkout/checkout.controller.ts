import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { HttpError, forbidden, notFound } from '../../lib/http';
import { moveFunds, postSingleEntry, runInTx } from '../../lib/ledger';

/** Public: shows what a payment link is for before the customer signs in. */
export const checkoutPublicRouter = Router();

checkoutPublicRouter.get('/checkout/:code', async (req, res) => {
  const link = await prisma.paymentLink.findUnique({
    where: { code: String(req.params.code) },
    include: { merchant: { select: { businessName: true, websiteUrl: true } } },
  });
  if (!link || !link.active) throw notFound('Payment link not found');
  res.json({ link: { code: link.code, amount: link.amount, description: link.description, merchant: link.merchant } });
});

/** Authenticated: pays a link from the customer's wallet, applying an optional voucher. */
export const checkoutRouter = Router();

const paySchema = z.object({ voucherCode: z.string().trim().toUpperCase().max(32).optional() });

checkoutRouter.post('/checkout/:code/pay', async (req, res) => {
  const { voucherCode } = paySchema.parse(req.body ?? {});
  const payer = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { wallet: true } });
  if (!payer?.wallet) throw notFound('Wallet not found');
  if (payer.role !== 'customer') throw forbidden('Only customer wallets can pay merchants');
  if (payer.status === 'FROZEN') throw forbidden('Account is frozen');

  const link = await prisma.paymentLink.findUnique({
    where: { code: String(req.params.code) },
    include: { merchant: { include: { user: { include: { wallet: true } } } } },
  });
  if (!link || !link.active) throw notFound('Payment link not found');

  const result = await runInTx(async (tx) => {
    const transfer = await moveFunds(tx, {
      kind: 'PAYMENT',
      fromWalletId: payer.wallet!.id,
      toWalletId: link.merchant.user.wallet!.id,
      amount: link.amount,
      memo: link.description,
      debitText: `Payment to ${link.merchant.businessName}`,
      creditText: `Payment from ${payer.fullName}`,
    });
    const payment = await tx.payment.create({
      data: { linkId: link.id, merchantId: link.merchantId, payerId: payer.id, transferId: transfer.id, amount: link.amount },
    });

    let cashback: Prisma.Decimal | null = null;
    if (voucherCode) {
      const voucher = await tx.voucher.findUnique({ where: { code: voucherCode } });
      if (!voucher || !voucher.active) throw new HttpError(422, 'Voucher is not valid');
      const used = await tx.voucherRedemption.count({ where: { voucherId: voucher.id, userId: payer.id } });
      if (used >= voucher.firstNPayments) throw new HttpError(422, `Voucher applies to your first ${voucher.firstNPayments} payments only`);
      const raw = link.amount.mul(voucher.percent).div(100).toDecimalPlaces(2);
      cashback = Prisma.Decimal.min(raw, voucher.maxCashback);
      await tx.voucherRedemption.create({ data: { voucherId: voucher.id, userId: payer.id, paymentId: payment.id, amount: cashback } });
      await postSingleEntry(tx, payer.wallet!.id, 'CREDIT', cashback, `Cashback ${voucher.code} on payment #${payment.id}`);
    }
    return { payment, cashback };
  });

  await audit(req, 'MERCHANT_PAYMENT', {
    targetType: 'payment',
    targetId: result.payment.id,
    metadata: { amount: link.amount.toFixed(2), merchantId: link.merchantId, cashback: result.cashback?.toFixed(2) ?? null },
  });
  res.status(201).json({ payment: result.payment, cashback: result.cashback });
});