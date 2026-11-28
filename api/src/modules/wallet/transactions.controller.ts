import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { idParam, notFound } from '../../lib/http';
import { authorize } from '../../lib/authorize';
import { searchStatement } from './search.repo';

export const walletRouter = Router();

async function myWallet(userId: number) {
  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  if (!wallet) throw notFound('Wallet not found');
  return wallet;
}

walletRouter.get('/wallets/me', async (req, res) => {
  const wallet = await myWallet(req.user!.id);
  res.json({ wallet: { id: wallet.id, currency: wallet.currency, balance: wallet.balance } });
});

const searchSchema = z.object({
  q: z.string().max(200).optional(),
  sort: z.string().max(200).optional(),
  dir: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

walletRouter.get('/transactions', async (req, res) => {
  const query = searchSchema.parse(req.query);
  const wallet = await myWallet(req.user!.id);
  const rows = await searchStatement({ walletId: wallet.id, ...query, pageSize: 20 });
  res.json({ page: query.page, transactions: rows });
});

// Statement download for the last 90 days (CSV opens in Excel / Google Sheets).
walletRouter.get('/transactions/export.csv', async (req, res) => {
  const wallet = await myWallet(req.user!.id);
  const since = new Date(Date.now() - 90 * 86_400_000);
  const rows = await prisma.ledgerEntry.findMany({ where: { walletId: wallet.id, createdAt: { gte: since } }, orderBy: { createdAt: 'asc' } });
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = ['Date,Description,Debit,Credit,Balance'];
  for (const r of rows) {
    const amt = r.amount.toFixed(2);
    lines.push([r.createdAt.toISOString(), cell(r.description), r.direction === 'DEBIT' ? amt : '', r.direction === 'CREDIT' ? amt : '', r.balanceAfter.toFixed(2)].join(','));
  }
  res.type('text/csv').attachment(`finora-statement-${wallet.id}.csv`).send(lines.join('\n') + '\n');
});

// Transaction receipt, linked from statements and from e-mail notifications.
walletRouter.get('/transactions/:id', async (req, res) => {
  const id = idParam(req);
  // Only the sender, the recipient, compliance and admin may read a receipt (fix for V05).
  const transfer = await prisma.transfer.findUnique({
    where: { id },
    include: {
      senderWallet: { select: { id: true, user: { select: { id: true, fullName: true, phone: true } } } },
      recipientWallet: { select: { id: true, user: { select: { id: true, fullName: true, phone: true } } } },
      entries: { select: { id: true, walletId: true, direction: true, amount: true, balanceAfter: true, createdAt: true } },
    },
  });
  if (!transfer) throw notFound('Transaction not found');
  authorize(req, [transfer.senderWallet.user.id, transfer.recipientWallet.user.id], ['compliance', 'admin']);
  res.json({ transaction: transfer });
});
