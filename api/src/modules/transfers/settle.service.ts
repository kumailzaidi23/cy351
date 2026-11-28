import { Prisma, type TransferStatus } from '@prisma/client';
import { prisma } from '../../db';
import { HttpError, notFound } from '../../lib/http';

const party = { select: { id: true, user: { select: { fullName: true, status: true, dailyLimit: true } } } } as const;

/**
 * Moves money for a confirmed or approved transfer and writes the two ledger rows (fix for V16).
 *
 * Everything happens in one database transaction:
 *  1. the transfer row is locked and must still be in `expected` state — a second concurrent
 *     confirm for the same transfer waits, then sees SETTLED and stops (idempotent);
 *  2. both wallets are locked in id order (no deadlock between opposite transfers), so balance
 *     and daily-limit checks see committed values and nobody can spend between check and debit;
 *  3. the database itself refuses a negative balance (CHECK constraint, migration 20261212).
 */
export async function settleTransfer(transferId: number, expected: TransferStatus) {
  return prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: TransferStatus }[]>`
      SELECT status FROM transfers WHERE id = ${transferId} FOR UPDATE`;
    if (!locked) throw notFound('Transfer not found');
    if (locked.status !== expected) throw new HttpError(409, `Transfer is ${locked.status}`);

    const t = await tx.transfer.findUniqueOrThrow({
      where: { id: transferId },
      include: { senderWallet: party, recipientWallet: party },
    });
    const ids = [t.senderWalletId, t.recipientWalletId].sort((a, b) => a - b);
    const rows = await tx.$queryRaw<{ id: number; balance: Prisma.Decimal }[]>`
      SELECT id, balance FROM wallets WHERE id IN (${ids[0]}, ${ids[1]}) ORDER BY id FOR UPDATE`;
    const senderBalance = new Prisma.Decimal(rows.find((r) => r.id === t.senderWalletId)!.balance);
    if (senderBalance.lessThan(t.amount)) throw new HttpError(422, 'Insufficient balance');

    if (t.senderWallet.user.status === 'FROZEN' || t.recipientWallet.user.status === 'FROZEN') {
      throw new HttpError(422, 'Account is frozen');
    }
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const spent = await tx.transfer.aggregate({
      where: { senderWalletId: t.senderWalletId, kind: 'P2P', status: 'SETTLED', settledAt: { gte: dayStart } },
      _sum: { amount: true },
    });
    if ((spent._sum.amount ?? new Prisma.Decimal(0)).plus(t.amount).greaterThan(t.senderWallet.user.dailyLimit)) {
      throw new HttpError(422, 'Daily limit reached');
    }

    const debited = await tx.wallet.update({ where: { id: t.senderWalletId }, data: { balance: { decrement: t.amount } } });
    const credited = await tx.wallet.update({ where: { id: t.recipientWalletId }, data: { balance: { increment: t.amount } } });
    await tx.ledgerEntry.createMany({
      data: [
        { walletId: t.senderWalletId, transferId: t.id, direction: 'DEBIT', amount: t.amount, balanceAfter: debited.balance, description: `Transfer to ${t.recipientWallet.user.fullName}` },
        { walletId: t.recipientWalletId, transferId: t.id, direction: 'CREDIT', amount: t.amount, balanceAfter: credited.balance, description: `Transfer from ${t.senderWallet.user.fullName}` },
      ],
    });
    return tx.transfer.update({ where: { id: t.id }, data: { status: 'SETTLED', settledAt: new Date() } });
  });
}
