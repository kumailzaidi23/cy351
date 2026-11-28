import { Prisma } from '@prisma/client';
import { HttpError, notFound } from '../../lib/http';
import { moveFunds, runInTx } from '../../lib/ledger';

/**
 * Refunds part or all of a customer's payment from the merchant's wallet.
 *
 * VULN: V17 — each refund is compared with the original payment amount, not with what is
 * still refundable (amount − refundedAmount). Repeated partial refunds of one PKR 10,000
 * payment can pay the customer far more than they paid. The merchant UI hides the Refund
 * button once a payment has any refund, so the flaw is only reachable through the API.
 */
export async function refundPayment(merchantId: number, paymentId: number, amount: Prisma.Decimal, reason?: string) {
  return runInTx(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { merchant: { include: { user: { include: { wallet: true } } } }, transfer: true },
    });
    if (!payment || payment.merchantId !== merchantId) throw notFound('Payment not found');
    if (amount.greaterThan(payment.amount)) throw new HttpError(422, 'Refund exceeds the payment amount');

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
