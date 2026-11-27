import { Router } from 'express';
import { prisma } from '../../db';
import { notFound } from '../../lib/http';
import { requireRole } from '../../middleware/rbac';

// Phase 1: merchant profile only. Payment links, refunds and payouts arrive in Phase 2.
export const merchantRouter = Router();
merchantRouter.use(requireRole('merchant'));

merchantRouter.get('/profile', async (req, res) => {
  const profile = await prisma.merchantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!profile) throw notFound('Merchant profile not found');
  res.json({ merchant: profile });
});
