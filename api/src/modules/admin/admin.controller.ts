import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { idParam, notFound } from '../../lib/http';

export const adminRouter = Router();

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  role: z.enum(['customer', 'merchant', 'compliance', 'admin']).optional(),
});

adminRouter.get('/users', async (req, res) => {
  const { q, role } = listSchema.parse(req.query);
  const users = await prisma.user.findMany({
    where: {
      role,
      OR: q
        ? [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { email: { contains: q, mode: 'insensitive' } }]
        : undefined,
    },
    orderBy: { id: 'asc' },
    take: 100,
    select: {
      id: true, fullName: true, phone: true, email: true, role: true, status: true,
      kycTier: true, dailyLimit: true, createdAt: true, wallet: { select: { balance: true } },
    },
  });
  res.json({ users });
});

const patchSchema = z
  .object({
    role: z.enum(['customer', 'merchant', 'compliance', 'admin']),
    status: z.enum(['ACTIVE', 'PENDING_KYC', 'FROZEN']),
    kycTier: z.number().int().min(0).max(2),
    dailyLimit: z.number().positive().max(10_000_000),
  })
  .partial()
  .strict();

adminRouter.patch('/users/:id', async (req, res) => {
  const id = idParam(req);
  const data = patchSchema.parse(req.body);
  const before = await prisma.user.findUnique({ where: { id }, select: { role: true, status: true, kycTier: true, dailyLimit: true } });
  if (!before) throw notFound('User not found');
  const user = await prisma.user.update({
    where: { id },
    data: { ...data, dailyLimit: data.dailyLimit === undefined ? undefined : new Prisma.Decimal(data.dailyLimit) },
    select: { id: true, fullName: true, role: true, status: true, kycTier: true, dailyLimit: true },
  });
  await audit(req, 'ADMIN_USER_UPDATED', {
    targetType: 'user',
    targetId: id,
    metadata: { before: { ...before, dailyLimit: before.dailyLimit.toFixed(2) }, changes: data },
  });
  res.json({ user });
});

const auditSchema = z.object({
  actor: z.coerce.number().int().positive().optional(),
  action: z.string().trim().max(60).optional(),
  from: z.coerce.date().optional(),
});

adminRouter.get('/audit-logs', async (req, res) => {
  const { actor, action, from } = auditSchema.parse(req.query);
  const logs = await prisma.auditLog.findMany({
    where: { actorId: actor, action: action ? { contains: action, mode: 'insensitive' } : undefined, createdAt: from ? { gte: from } : undefined },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { actor: { select: { fullName: true, role: true } } },
  });
  res.json({ logs });
});
