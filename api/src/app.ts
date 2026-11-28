import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { prisma } from './db';
import { redis } from './redis';
import { errorHandler, notFound } from './lib/http';
import { requireAuth } from './middleware/auth';
import { requireRole } from './middleware/rbac';
import { authRouter } from './modules/identity/auth.controller';
import { profileRouter } from './modules/identity/profile.controller';
import { walletRouter } from './modules/wallet/transactions.controller';
import { transfersRouter } from './modules/transfers/transfers.controller';
import { adminRouter } from './modules/admin/admin.controller';
import { complianceRouter } from './modules/compliance/compliance.controller';
import { merchantRouter } from './modules/merchant/merchant.controller';
import { resetRouter } from './modules/identity/reset';
import { kycRouter } from './modules/kyc/kyc.controller';
import { checkoutPublicRouter, checkoutRouter } from './modules/checkout/checkout.controller';
import { config } from './config';

export const app = express();
app.set('trust proxy', 1); // behind the web container's nginx
app.disable('x-powered-by');

// Fix for V14: the SPA is served from the same origin as the API, so it needs no CORS at all.
// Only the configured first-party origin is allowed (for local Vite dev), and "null" or any
// other origin gets no Access-Control-Allow-* headers, so browsers block cross-site reads.
app.use(cors({ origin: [config.appOrigin], credentials: true }));
app.use(express.json({ limit: '100kb' }));
// Form posts are accepted so the checkout widget and no-JS fallbacks work.
app.use(express.urlencoded({ extended: false }));
// VULN: V13 — a POST with `_method=PUT` (form field) is treated as a PUT, so a plain HTML form
// on another site can reach PUT endpoints. Combined with SameSite=None cookies and no CSRF token.
app.use((req, _res, next) => {
  const override = req.body?._method;
  if (req.method === 'POST' && typeof override === 'string' && /^(PUT|PATCH|DELETE)$/i.test(override)) {
    req.method = override.toUpperCase();
  }
  next();
});
app.use(cookieParser());

const api = express.Router();

api.get('/health', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  await redis.ping();
  res.json({ status: 'ok' });
});

// Public routes first; every route below this boundary requires a valid access token.
api.use('/auth', authRouter);
api.use('/auth', resetRouter);
api.use(checkoutPublicRouter);
// VULN: V15 — uploaded KYC files are served from the application origin with a Content-Type
// derived from their extension, and without authentication.
api.use('/uploads', express.static(config.uploadDir));
api.use(requireAuth);
// Explicit allow-list: only the admin role reaches /admin (fix for V06).
api.use('/admin', requireRole('admin'), adminRouter);
api.use('/compliance', complianceRouter);
api.use('/merchant', merchantRouter);
api.use(walletRouter);
api.use(transfersRouter);
api.use(profileRouter);
api.use(kycRouter);
api.use(checkoutRouter);

app.use('/api/v1', api);
app.use(() => {
  throw notFound('Route not found');
});
app.use(errorHandler);
