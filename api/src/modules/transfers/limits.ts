import { Prisma } from '@prisma/client';
import { config } from '../../config';
import { prisma } from '../../db';

/**
 * Decides whether an OTP-confirmed transfer must wait for compliance review (fix for V18).
 *
 * Held when the transfer alone is above the threshold, or when, together with the sender's
 * other transfers to the same recipient in the last 24 hours (settled, approved or still
 * waiting for review), it would pass the threshold. Splitting PKR 1,000,000 into ten
 * PKR 99,000 transfers therefore sends the second one to review.
 */
export async function needsReview(t: { id: number; amount: Prisma.Decimal; senderWalletId: number; recipientWalletId: number }): Promise<boolean> {
  if (t.amount.greaterThan(config.reviewThreshold)) return true;
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const agg = await prisma.transfer.aggregate({
    where: {
      id: { not: t.id },
      senderWalletId: t.senderWalletId,
      recipientWalletId: t.recipientWalletId,
      kind: 'P2P',
      createdAt: { gte: since },
      status: { in: ['SETTLED', 'APPROVED', 'PENDING_REVIEW'] },
    },
    _sum: { amount: true },
  });
  return (agg._sum.amount ?? new Prisma.Decimal(0)).plus(t.amount).greaterThan(config.reviewThreshold);
}
