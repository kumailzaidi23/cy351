import { Prisma } from '@prisma/client';
import { prisma } from '../../db';
import { postSingleEntry } from '../../lib/ledger';

/**
 * Daily settlement: pays each merchant's whole wallet balance to the payout IBAN registered at
 * the moment the job runs, and records a payout row. Merchants without an IBAN are skipped.
 */
export async function runSettlement() {
  const merchants = await prisma.merchantProfile.findMany({
    where: { payoutIban: { not: null } },
    include: { user: { include: { wallet: true } } },
  });
  const paid: { merchantId: number; amount: string; iban: string }[] = [];
  for (const m of merchants) {
    const wallet = m.user.wallet;
    if (!wallet || m.user.status === 'FROZEN') continue;
    await prisma.$transaction(async (tx) => {
      const [w] = await tx.$queryRaw<{ balance: Prisma.Decimal }[]>`SELECT balance FROM wallets WHERE id = ${wallet.id} FOR UPDATE`;
      const amount = new Prisma.Decimal(w.balance);
      if (amount.lessThanOrEqualTo(0)) return;
      await postSingleEntry(tx, wallet.id, 'DEBIT', amount, `Settlement payout to ${m.payoutIban}`);
      await tx.payout.create({ data: { merchantId: m.id, amount, iban: m.payoutIban! } });
      paid.push({ merchantId: m.id, amount: amount.toFixed(2), iban: m.payoutIban! });
    });
  }
  await prisma.auditLog.create({ data: { action: 'SETTLEMENT_RUN', metadata: { payouts: paid } } });
  return paid;
}

export function scheduleSettlement(intervalMs: number) {
  const timer = setInterval(() => {
    runSettlement().catch((err) => console.error('settlement run failed', err));
  }, intervalMs);
  timer.unref();
  return timer;
}
