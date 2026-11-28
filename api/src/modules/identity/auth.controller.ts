import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../../db';
import { config } from '../../config';
import { audit } from '../../lib/audit';
import { HttpError, badRequest } from '../../lib/http';
import { publicUser } from '../../lib/serialize';
import { REFRESH_COOKIE } from '../../middleware/auth';
import { clearSessionCookies, issueTokens, setSessionCookies } from './session';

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

  const tokens = issueTokens(user);
  setSessionCookies(res, tokens);
  res.status(201).json({ user: publicUser(user), ...tokens });
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3), // phone or e-mail
  password: z.string().min(1),
});

// VULN: V04 — no per-account or per-IP attempt limit, lockout or delay on login.
authRouter.post('/login', async (req, res) => {
  const { identifier, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findFirst({
    where: { OR: [{ phone: identifier }, { email: identifier.toLowerCase() }] },
    include: { wallet: true },
  });
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !ok) {
    await audit(req, 'LOGIN_FAILED', { actorId: user?.id ?? null, metadata: { identifier } });
    throw new HttpError(401, 'Invalid credentials');
  }
  if (user.status === 'FROZEN') {
    await audit(req, 'LOGIN_BLOCKED_FROZEN', { actorId: user.id });
    throw new HttpError(403, 'Account is frozen. Contact support.');
  }
  await audit(req, 'LOGIN_SUCCESS', { actorId: user.id });

  const tokens = issueTokens(user);
  setSessionCookies(res, tokens);
  res.json({ user: publicUser(user), ...tokens });
});

authRouter.post('/refresh', async (req, res) => {
  const token: string | undefined = req.body?.refreshToken ?? req.cookies?.[REFRESH_COOKIE];
  if (!token) throw badRequest('refreshToken required');
  let claims: { sub: string; typ?: string };
  try {
    claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer: config.jwtIssuer, audience: config.jwtAudience }) as typeof claims;
  } catch {
    throw new HttpError(401, 'Invalid refresh token');
  }
  if (claims.typ !== 'refresh') throw new HttpError(401, 'Invalid refresh token');
  // VULN: V02 — any unexpired refresh JWT is accepted; there is no revocation list or rotation check.
  const user = await prisma.user.findUnique({ where: { id: Number(claims.sub) } });
  if (!user) throw new HttpError(401, 'Invalid refresh token');

  const tokens = issueTokens(user);
  setSessionCookies(res, tokens);
  res.json(tokens);
});

authRouter.post('/logout', async (req, res) => {
  // VULN: V02 — logout only clears browser cookies; previously issued tokens remain valid.
  clearSessionCookies(res);
  await audit(req, 'LOGOUT');
  res.status(204).end();
});
