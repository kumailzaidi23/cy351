import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { HttpError, badRequest } from '../../lib/http';
import { publicUser } from '../../lib/serialize';
import { REFRESH_COOKIE, verifyAccess } from '../../middleware/auth';
import { clearSessionCookies, createSession, endSession, rotateRefresh, setSessionCookies, sidForRefresh } from './session';
import { clear, hit } from '../../lib/ratelimit';
import { redis } from '../../redis';

export const authRouter = Router();

const phone = z.string().regex(/^03\d{9}$/, 'Phone must look like 03XXXXXXXXX');
const cnic = z.string().regex(/^\d{5}-\d{7}-\d$/, 'CNIC must look like 35202-1234567-1');

const registerSchema = z
  .object({
    fullName: z.string().trim().min(3).max(80),
    phone,
    email: z.string().trim().toLowerCase().email(),
    cnic,
    password: z.string().min(8).max(128),
    accountType: z.enum(['customer', 'merchant']).default('customer'),
    businessName: z.string().trim().min(2).max(80).optional(),
  })
  .refine((v) => v.accountType !== 'merchant' || !!v.businessName, {
    message: 'businessName is required for merchant accounts',
    path: ['businessName'],
  });

authRouter.post('/register', async (req, res) => {
  const body = registerSchema.parse(req.body);
  const taken = await prisma.user.findFirst({
    where: { OR: [{ phone: body.phone }, { email: body.email }, { cnic: body.cnic }] },
    select: { id: true },
  });
  if (taken) throw new HttpError(409, 'An account with these details already exists');

  const user = await prisma.user.create({
    data: {
      fullName: body.fullName,
      phone: body.phone,
      email: body.email,
      cnic: body.cnic,
      passwordHash: await bcrypt.hash(body.password, 10),
      role: body.accountType,
      wallet: { create: {} },
      merchant: body.accountType === 'merchant' ? { create: { businessName: body.businessName! } } : undefined,
    },
    include: { wallet: true },
  });
  await audit(req, 'USER_REGISTERED', { actorId: user.id, targetType: 'user', targetId: user.id });

  const tokens = await createSession(user);
  setSessionCookies(res, tokens);
  res.status(201).json({ user: publicUser(user), ...tokens });
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3), // phone or e-mail
  password: z.string().min(1),
});

// Login throttling (fix for V04): 10 failures per account per 15 minutes, and 50 attempts per IP
// per 15 minutes. The per-IP limit is generous because mobile carriers put many customers
// behind one CGNAT address; the per-account limit is what stops password guessing.
authRouter.post('/login', async (req, res) => {
  const { identifier, password } = loginSchema.parse(req.body);
  const account = identifier.toLowerCase();
  await hit(`login:ip:${req.ip}`, 50, 900);
  if (Number(await redis.get(`rl:login:acct:${account}`)) >= 10) {
    throw new HttpError(429, 'Too many failed sign-ins for this account. Try again in 15 minutes or reset your password.');
  }
  const user = await prisma.user.findFirst({
    where: { OR: [{ phone: identifier }, { email: account }] },
    include: { wallet: true },
  });
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !ok) {
    await hit(`login:acct:${account}`, Number.MAX_SAFE_INTEGER, 900);
    await audit(req, 'LOGIN_FAILED', { actorId: user?.id ?? null, metadata: { identifier } });
    throw new HttpError(401, 'Invalid credentials');
  }
  await clear(`login:acct:${account}`);
  if (user.status === 'FROZEN') {
    await audit(req, 'LOGIN_BLOCKED_FROZEN', { actorId: user.id });
    throw new HttpError(403, 'Account is frozen. Contact support.');
  }
  await audit(req, 'LOGIN_SUCCESS', { actorId: user.id });

  const tokens = await createSession(user);
  setSessionCookies(res, tokens);
  res.json({ user: publicUser(user), ...tokens });
});

// Rotates the refresh token. A token that was already rotated ends the whole session (theft signal).
authRouter.post('/refresh', async (req, res) => {
  const token: string | undefined = req.body?.refreshToken ?? req.cookies?.[REFRESH_COOKIE];
  if (!token) throw badRequest('refreshToken required');
  const { userId, tokens } = await rotateRefresh(token);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true } });
  if (!user || user.status === 'FROZEN') throw new HttpError(401, 'Invalid refresh token');
  setSessionCookies(res, tokens);
  res.json(tokens);
});

// Ends the server-side session named by the refresh token or the access token.
authRouter.post('/logout', async (req, res) => {
  const refresh: string | undefined = req.body?.refreshToken ?? req.cookies?.[REFRESH_COOKIE];
  let sid = refresh ? await sidForRefresh(refresh) : null;
  let actorId: number | null = null;
  const header = req.get('authorization');
  const access = header?.startsWith('Bearer ') ? header.slice(7).trim() : req.cookies?.kp_at;
  if (access) {
    try {
      const claims = verifyAccess(access);
      actorId = Number(claims.sub);
      sid ??= claims.sid ?? null;
    } catch {
      // expired access token: the refresh token (if any) still identifies the session
    }
  }
  if (sid) await endSession(sid);
  clearSessionCookies(res);
  await audit(req, 'LOGOUT', { actorId });
  res.status(204).end();
});
