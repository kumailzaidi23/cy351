import { Prisma } from '@prisma/client';
import { HttpError, notFound } from '../../lib/http';
import { moveFunds, runInTx } from '../../lib/ledger';

/**
 * Refunds part or all of a customer's payment from the merchant's wallet.
 *
 * Fix for V17: the payment row is locked for the whole transaction and the refund is checked
 * against what is still refundable (amount − refundedAmount), so the total of all refunds can
 * never exceed the payment, however many calls arrive or how they interleave.
 */
export async function refundPayment(merchantId: number, paymentId: number, amount: Prisma.Decimal, reason?: string) {
  return runInTx(async (tx) => {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { merchant: { include: { user: { include: { wallet: true } } } }, transfer: true },
    });
    if (!payment || payment.merchantId !== merchantId) throw notFound('Payment not found');
    const refundable = payment.amount.minus(payment.refundedAmount);
    if (amount.greaterThan(refundable)) {
      throw new HttpError(422, `Refund exceeds the remaining refundable amount (PKR ${refundable.toFixed(2)})`);
    }

    const merchantWallet = payment.merchant.user.wallet!;
    const transfer = await moveFunds(tx, {
      kind: 'REFUND',
      fromWalletId: merchantWallet.id,
      toWalletId: payment.transfer.senderWalletId,
      amount,
      memo: reason,
      debitText: `Refund for payment #${payment.id}`,
      creditText: `Refund from ${payment.merchant.businessName}`,
    });
    const refund = await tx.refund.create({ data: { paymentId, transferId: transfer.id, amount, reason } });
    const updated = await tx.payment.update({ where: { id: paymentId }, data: { refundedAmount: { increment: amount } } });
    return { refund, payment: updated };
  });
}
