import { prisma } from '../../db';
import { HttpError, notFound } from '../../lib/http';

const party = { select: { id: true, user: { select: { fullName: true } } } } as const;

/**
 * Moves money for a confirmed transfer and writes the two ledger rows.
 *
 * VULN: V16 — check-then-act race. The balance check and the status check (done by the caller)
 * happen in separate statements from the writes, with no transaction, no row lock
 * (SELECT … FOR UPDATE), no CHECK (balance >= 0) and no idempotency key. Parallel confirm
 * requests for one transfer, or for several transfers from one wallet, all pass the checks
 * and each debits the wallet — it can go negative and the recipient is credited repeatedly.
 */
export async function settleTransfer(transferId: number) {
  const t = await prisma.transfer.findUnique({
    where: { id: transferId },
    include: { senderWallet: party, recipientWallet: party },
  });
  if (!t) throw notFound('Transfer not found');

  const sender = await prisma.wallet.findUniqueOrThrow({ where: { id: t.senderWalletId } });
  if (sender.balance.lessThan(t.amount)) throw new HttpError(422, 'Insufficient balance');

  const debited = await prisma.wallet.update({
    where: { id: t.senderWalletId },
    data: { balance: { decrement: t.amount } },
  });
  const credited = await prisma.wallet.update({
    where: { id: t.recipientWalletId },
    data: { balance: { increment: t.amount } },
  });

  await prisma.ledgerEntry.createMany({
    data: [
      {
        walletId: t.senderWalletId,
        transferId: t.id,
        direction: 'DEBIT',
        amount: t.amount,
        balanceAfter: debited.balance,
        description: `Transfer to ${t.recipientWallet.user.fullName}`,
      },
      {
        walletId: t.recipientWalletId,
        transferId: t.id,
        direction: 'CREDIT',
        amount: t.amount,
        balanceAfter: credited.balance,
        description: `Transfer from ${t.senderWallet.user.fullName}`,
      },
    ],
  });

  return prisma.transfer.update({ where: { id: t.id }, data: { status: 'SETTLED', settledAt: new Date() } });
}
