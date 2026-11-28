import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/http';
import { publicUser } from '../../lib/serialize';
import { hit } from '../../lib/ratelimit';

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
  // Fix for V09: select only what the confirm screen shows, masked; 30 lookups per user per hour
  // so the endpoint cannot be used to walk phone-number ranges.
  await hit(`lookup:user:${req.user!.id}`, 30, 3600, 'Too many lookups. Try again later.');
  const user = await prisma.user.findUnique({ where: { phone }, select: { fullName: true, status: true } });
  if (!user || user.status === 'FROZEN') throw notFound('No Finora account for this number');
  const [first, ...rest] = user.fullName.split(' ');
  res.json({ user: { fullName: [first, ...rest.map((w) => `${w[0]}.`)].join(' ') } });
});
