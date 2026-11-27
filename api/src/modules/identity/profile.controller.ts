import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/http';
import { publicUser } from '../../lib/serialize';

export const profileRouter = Router();

profileRouter.get('/me', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { wallet: true } });
  if (!user) throw notFound('User not found');
  res.json({ user: publicUser(user) });
});

profileRouter.patch('/me', async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw badRequest('JSON object expected');
  // VULN: V08 — mass assignment. The SPA only sends { fullName, email }, but the whole body is
  // handed to Prisma, so kycTier, dailyLimit, status or role can be set by the account owner.
  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data: req.body,
    include: { wallet: true },
  });
  await audit(req, 'PROFILE_UPDATED', { targetType: 'user', targetId: user.id, metadata: { fields: Object.keys(req.body) } });
  res.json({ user: publicUser(user) });
});

profileRouter.get('/me/activity', async (req, res) => {
  const logs = await prisma.auditLog.findMany({
    where: { actorId: req.user!.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: { id: true, action: true, targetType: true, targetId: true, ip: true, createdAt: true },
  });
  res.json({ activity: logs });
});

const lookupSchema = z.object({ phone: z.string().regex(/^03\d{9}$/) });

// Used by "Send money" to show the recipient's name before the sender confirms.
profileRouter.get('/users/lookup', async (req, res) => {
  const { phone } = lookupSchema.parse(req.query);
  // VULN: V09 — excessive data exposure. The full user row (CNIC, e-mail, KYC tier, status,
  // password hash) is returned although the UI only displays fullName. Not rate limited.
  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) throw notFound('No KhaataPay account for this number');
  res.json({ user });
});
