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

// Only these fields are user-editable (fix for V08). `.strict()` rejects anything else, so
// kycTier, dailyLimit, status and role can only change through compliance or admin routes.
const profileSchema = z
  .object({
    fullName: z.string().trim().min(3).max(80),
    email: z.string().trim().toLowerCase().email(),
  })
  .partial()
  .strict();

profileRouter.patch('/me', async (req, res) => {
  const data = profileSchema.parse(req.body);
  if (data.email) {
    const taken = await prisma.user.findFirst({ where: { email: data.email, NOT: { id: req.user!.id } }, select: { id: true } });
    if (taken) throw badRequest('This e-mail is already in use');
  }
  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data,
    include: { wallet: true },
  });
  await audit(req, 'PROFILE_UPDATED', { targetType: 'user', targetId: user.id, metadata: { fields: Object.keys(data) } });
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
  if (!user) throw notFound('No Finora account for this number');
  res.json({ user });
});
