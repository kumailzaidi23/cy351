import { Prisma, type TransferKind } from '@prisma/client';
import { prisma } from '../db';
import { HttpError } from './http';

type Tx = Prisma.TransactionClient;

interface MoveOptions {
  kind: TransferKind;
  fromWalletId: number;
  toWalletId: number;
  amount: Prisma.Decimal;
  memo?: string;
  debitText: string;
  creditText: string;
}

/**
 * Moves money between two wallets inside the caller's transaction and writes the transfer row
 * plus both ledger rows. Used by merchant payments, refunds and reversals. The sender row is
 * locked first so concurrent calls on one wallet serialise.
 *
 * P2P transfers still go through transfers/settle.service.ts, which is where V16 lives.
 */
export async function moveFunds(tx: Tx, o: MoveOptions) {
  const [from] = await tx.$queryRaw<{ balance: Prisma.Decimal }[]>`
    SELECT balance FROM wallets WHERE id = ${o.fromWalletId} FOR UPDATE`;
  if (!from) throw new HttpError(404, 'Wallet not found');
  if (new Prisma.Decimal(from.balance).lessThan(o.amount)) throw new HttpError(422, 'Insufficient balance');

  const transfer = await tx.transfer.create({
    data: {
      kind: o.kind,
      senderWalletId: o.fromWalletId,
      recipientWalletId: o.toWalletId,
      amount: o.amount,
      memo: o.memo,
      status: 'SETTLED',
      settledAt: new Date(),
    },
  });
  const debited = await tx.wallet.update({ where: { id: o.fromWalletId }, data: { balance: { decrement: o.amount } } });
  const credited = await tx.wallet.update({ where: { id: o.toWalletId }, data: { balance: { increment: o.amount } } });
  await tx.ledgerEntry.createMany({
    data: [
      { walletId: o.fromWalletId, transferId: transfer.id, direction: 'DEBIT', amount: o.amount, balanceAfter: debited.balance, description: o.debitText },
      { walletId: o.toWalletId, transferId: transfer.id, direction: 'CREDIT', amount: o.amount, balanceAfter: credited.balance, description: o.creditText },
    ],
  });
  return transfer;
}

/** Single-sided entry against the platform float (cashback) or the bank (payout). */
export async function postSingleEntry(tx: Tx, walletId: number, direction: 'DEBIT' | 'CREDIT', amount: Prisma.Decimal, description: string) {
  const w = await tx.wallet.update({
    where: { id: walletId },
    data: { balance: direction === 'CREDIT' ? { increment: amount } : { decrement: amount } },
  });
  await tx.ledgerEntry.create({ data: { walletId, direction, amount, balanceAfter: w.balance, description } });
  return w;
}

export const runInTx = <T>(fn: (tx: Tx) => Promise<T>) => prisma.$transaction(fn);
