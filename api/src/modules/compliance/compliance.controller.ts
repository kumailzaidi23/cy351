import { Router } from 'express';
import { prisma } from '../../db';
import { requireRole } from '../../middleware/rbac';

// Phase 1: read-only review queue. Approve/reject (and planned V07) arrive in Phase 2.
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
