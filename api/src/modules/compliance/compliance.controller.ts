import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { HttpError, idParam, notFound } from '../../lib/http';
import { moveFunds, runInTx } from '../../lib/ledger';
import { requireRole } from '../../middleware/rbac';
import { approveTransfer, rejectTransfer } from './review.service';
import { endAllSessions } from '../identity/session';

export const complianceRouter = Router();
complianceRouter.use(requireRole('compliance'));

const party = { select: { id: true, user: { select: { id: true, fullName: true, phone: true, kycTier: true } } } } as const;

complianceRouter.get('/queue', async (_req, res) => {
  const transfers = await prisma.transfer.findMany({
    where: { status: 'PENDING_REVIEW' },
    orderBy: { createdAt: 'asc' },
    include: { senderWallet: party, recipientWallet: party },
  });
  res.json({ queue: transfers });
});

const decisionSchema = z.object({ reason: z.string().trim().max(500).optional() });
const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });

complianceRouter.post('/transfers/:id/approve', async (req, res) => {
  const { reason } = decisionSchema.parse(req.body ?? {});
  res.json({ transfer: await approveTransfer(req, idParam(req), reason) });
});

complianceRouter.post('/transfers/:id/reject', async (req, res) => {
  const { reason } = rejectSchema.parse(req.body);
  res.json({ transfer: await rejectTransfer(req, idParam(req), reason) });
});

// ---- Disputes ----------------------------------------------------------------------------

complianceRouter.get('/disputes', async (_req, res) => {
  const disputes = await prisma.transfer.findMany({
    where: { status: 'DISPUTED' },
    orderBy: { createdAt: 'asc' },
    include: { senderWallet: party, recipientWallet: party },
  });
  res.json({ disputes });
});

complianceRouter.post('/transfers/:id/reverse', async (req, res) => {
  const id = idParam(req);
  const { reason } = rejectSchema.parse(req.body);
  const result = await runInTx(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM transfers WHERE id = ${id} FOR UPDATE`;
    if (!locked) throw notFound('Transfer not found');
    if (locked.status !== 'DISPUTED') throw new HttpError(409, `Transfer is ${locked.status}`);
    const t = await tx.transfer.findUniqueOrThrow({ where: { id } });
    const back = await moveFunds(tx, {
      kind: 'REVERSAL',
      fromWalletId: t.recipientWalletId,
      toWalletId: t.senderWalletId,
      amount: t.amount,
      memo: `Reversal of transfer #${t.id}`,
      debitText: `Reversal of transfer #${t.id}`,
      creditText: `Reversal of transfer #${t.id}`,
    });
    const reversed = await tx.transfer.update({ where: { id }, data: { status: 'REVERSED', reviewedById: req.user!.id, reviewReason: reason } });
    return { reversed, reversalId: back.id };
  });
  await audit(req, 'TRANSFER_REVERSED', { targetType: 'transfer', targetId: id, metadata: { reason, reversalTransferId: result.reversalId } });
  res.json({ transfer: result.reversed });
});

// ---- KYC review --------------------------------------------------------------------------

complianceRouter.get('/kyc', async (_req, res) => {
  const documents = await prisma.kycDocument.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: { user: { select: { id: true, fullName: true, phone: true, cnic: true, kycTier: true } } },
  });
  res.json({ documents });
});

const kycDecision = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), reason: z.string().trim().max(500).optional() });

complianceRouter.post('/kyc/:id/decision', async (req, res) => {
  const id = idParam(req);
  const { decision, reason } = kycDecision.parse(req.body);
  const doc = await prisma.kycDocument.update({ where: { id }, data: { status: decision, reviewedById: req.user!.id, reviewReason: reason } });

  // Tier 1 after any approved identity document; tier 2 once CNIC front, back and selfie are all approved.
  const approved = await prisma.kycDocument.findMany({ where: { userId: doc.userId, status: 'APPROVED' }, select: { docType: true } });
  const types = new Set(approved.map((d) => d.docType));
  const tier = ['CNIC_FRONT', 'CNIC_BACK', 'SELFIE'].every((t) => types.has(t as never)) ? 2 : types.size > 0 ? 1 : 0;
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: doc.userId } });
  if (tier > owner.kycTier) {
    await prisma.user.update({
      where: { id: owner.id },
      data: {
        kycTier: tier,
        dailyLimit: new Prisma.Decimal(tier === 2 ? 500_000 : 100_000),
        status: owner.status === 'PENDING_KYC' ? 'ACTIVE' : owner.status,
      },
    });
  }
  await audit(req, 'KYC_REVIEWED', { targetType: 'kyc_document', targetId: id, metadata: { decision, userId: doc.userId, tier } });
  res.json({ document: doc, kycTier: Math.max(tier, owner.kycTier) });
});

// ---- Account freeze -----------------------------------------------------------------------

const freezeSchema = z.object({ frozen: z.boolean(), reason: z.string().trim().min(3).max(500) });

complianceRouter.post('/users/:id/freeze', async (req, res) => {
  const id = idParam(req);
  const { frozen, reason } = freezeSchema.parse(req.body);
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw notFound('User not found');
  if (target.role !== 'customer' && target.role !== 'merchant') throw new HttpError(403, 'Only customer and merchant accounts can be frozen');
  const user = await prisma.user.update({
    where: { id },
    data: { status: frozen ? 'FROZEN' : target.kycTier > 0 ? 'ACTIVE' : 'PENDING_KYC' },
    select: { id: true, fullName: true, status: true },
  });
  if (frozen) await endAllSessions(id);
  await audit(req, frozen ? 'ACCOUNT_FROZEN' : 'ACCOUNT_UNFROZEN', { targetType: 'user', targetId: id, metadata: { reason } });
  res.json({ user });
});

complianceRouter.get('/users', async (req, res) => {
  const q = z.string().trim().max(80).optional().parse(req.query.q);
  const users = await prisma.user.findMany({
    where: {
      role: { in: ['customer', 'merchant'] },
      OR: q ? [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] : undefined,
    },
    orderBy: { id: 'asc' },
    take: 100,
    select: { id: true, fullName: true, phone: true, role: true, status: true, kycTier: true },
  });
  res.json({ users });
});

// Filtered audit view for compliance: money movement, KYC and freeze events only.
complianceRouter.get('/audit-logs', async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    where: { OR: [{ action: { startsWith: 'TRANSFER_' } }, { action: { startsWith: 'KYC_' } }, { action: { startsWith: 'ACCOUNT_' } }] },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { actor: { select: { fullName: true, role: true } } },
  });
  res.json({ logs });
});