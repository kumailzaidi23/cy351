#!/usr/bin/env node
// API surface check: calls every route once, as the role that is meant to use it, and records the
// status. For authenticated routes it also records the status with no token, and for role-restricted
// routes the status for an ordinary customer. Run on a fresh seed:
//   node poc/routes.mjs vulnerable     -> poc/results/routes-vulnerable.json (+ -http.json)
import { writeFileSync } from 'node:fs';
import { BASE, PASSWORD, PEOPLE, PHONES, http, mail, otpFor, startTransfer, token, trace } from './lib.mjs';

const label = process.argv[2] ?? 'run';
const ORIGIN = new URL(BASE).origin;
const rows = [];
const stamp = String(Date.now()).slice(-8);

/**
 * One matrix row. `call(tok)` makes the request; `role` is who it is meant for ('public' = no token).
 * `expected` is the success status, or { vulnerable, hardened } where the branches deliberately differ.
 */
async function route(method, path, role, expected, call, { customerDenied = false } = {}) {
  trace.id = `${method} ${path}`;
  const want = typeof expected === 'number' ? expected : expected[label];
  const tok = role === 'public' ? undefined : await token(role);
  const r = await call(tok);
  const row = { method, path, role, expected: want, actual: r.status, ok: r.status === want };
  if (role !== 'public') {
    row.noToken = (await call(undefined)).status;
    row.ok &&= row.noToken === 401;
  }
  if (customerDenied) {
    row.asCustomer = (await call(await token('ayesha'))).status;
    row.ok &&= row.asCustomer === 403;
  }
  rows.push(row);
  console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${method.padEnd(6)} ${path.padEnd(40)} ${role.padEnd(10)} ${want} -> ${r.status}`
    + (row.noToken ? `  no-token ${row.noToken}` : '') + (row.asCustomer ? `  customer ${row.asCustomer}` : ''));
  return r;
}
const T = (tok) => (tok ? { token: tok } : {});

// ---- Health and identity ------------------------------------------------------------------
await route('GET', '/health', 'public', 200, () => http('GET', '/health'));

const email = `route${stamp}@example.pk`;
const reg = await route('POST', '/auth/register', 'public', 201, () => http('POST', '/auth/register', {
  json: { fullName: 'Route Check', phone: `039${stamp}`, email, cnic: `35202-${stamp.slice(1)}-1`, password: PASSWORD },
}));
const newUserId = reg.body.user?.id;
const session = (await route('POST', '/auth/login', 'public', 200,
  () => http('POST', '/auth/login', { json: { identifier: email, password: PASSWORD } }))).body;
const refreshed = (await route('POST', '/auth/refresh', 'public', 200,
  () => http('POST', '/auth/refresh', { json: { refreshToken: session.refreshToken } }))).body;
await route('POST', '/auth/logout', 'public', 204, () => http('POST', '/auth/logout', {
  token: refreshed.accessToken, json: { refreshToken: refreshed.refreshToken },
}));
const asked = Date.now();
await route('POST', '/auth/forgot-password', 'public', 200, () => http('POST', '/auth/forgot-password', { json: { email } }));
const resetToken = (await mail(email, 'Reset your Finora password', asked - 1000)).match(/token=([^\s]+)/)[1];
await route('POST', '/auth/reset-password', 'public', 200,
  () => http('POST', '/auth/reset-password', { json: { token: resetToken, password: PASSWORD } }));

await route('GET', '/checkout/:code', 'public', 200, () => http('GET', '/checkout/chai-catering'));

await route('GET', '/me', 'ayesha', 200, (t) => http('GET', '/me', T(t)));
await route('PATCH', '/me', 'usman', 200, (t) => http('PATCH', '/me', { ...T(t), json: { fullName: 'Usman Tariq' } }));
await route('GET', '/me/activity', 'ayesha', 200, (t) => http('GET', '/me/activity', T(t)));
await route('GET', '/users/lookup', 'usman', 200, (t) => http('GET', `/users/lookup?phone=${PHONES.fatima}`, T(t)));

// ---- Wallet --------------------------------------------------------------------------------
await route('GET', '/wallets/me', 'ayesha', 200, (t) => http('GET', '/wallets/me', T(t)));
await route('GET', '/transactions', 'ayesha', 200, (t) => http('GET', '/transactions?q=Rent&sort=le.amount&dir=ASC', T(t)));
await route('GET', '/transactions/export.csv', 'ayesha', 200, (t) => http('GET', '/transactions/export.csv', T(t)));
await route('GET', '/transactions/:id', 'ayesha', 200, (t) => http('GET', '/transactions/1', T(t)));

// ---- Transfers -----------------------------------------------------------------------------
const created = await route('POST', '/transfers', 'usman', 201,
  (t) => http('POST', '/transfers', { ...T(t), json: { recipientPhone: PHONES.fatima, amount: 500, memo: 'Route check' } }));
const sentId = created.body.transfer.id;
const otp = await otpFor(PEOPLE.usman, sentId);
await route('POST', '/transfers/:id/confirm', 'usman', 200,
  (t) => http('POST', `/transfers/${sentId}/confirm`, { ...T(t), json: { otp } }));
await route('GET', '/transfers', 'usman', 200, (t) => http('GET', '/transfers', T(t)));
await route('GET', '/transfers/:id', 'usman', 200, (t) => http('GET', `/transfers/${sentId}`, T(t)));
const toCancel = await startTransfer('usman', PHONES.fatima, 200, 'Cancel me');
await route('POST', '/transfers/:id/cancel', 'usman', 200, (t) => http('POST', `/transfers/${toCancel}/cancel`, T(t)));
await route('POST', '/transfers/:id/dispute', 'usman', 200,
  (t) => http('POST', `/transfers/${sentId}/dispute`, { ...T(t), json: { reason: 'Sent to the wrong number' } }));

// ---- KYC -----------------------------------------------------------------------------------
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const kycForm = () => {
  const f = new FormData();
  f.append('docType', 'SELFIE');
  f.append('cnicNumber', '37405-5678901-7');
  f.append('file', new Blob([png], { type: 'image/png' }), 'selfie.png');
  return f;
};
const up = await route('POST', '/kyc/documents', 'ali', 201, (t) => http('POST', '/kyc/documents', { ...T(t), form: kycForm() }));
const doc = up.body.document;
await route('GET', '/kyc/documents', 'ali', 200, (t) => http('GET', '/kyc/documents', T(t)));
await route('GET', '/kyc/documents/:id/file', 'ali', 200, (t) => http('GET', `/kyc/documents/${doc.id}/file`, T(t)));
// Static upload serving exists only on the vulnerable branch (V15). The hardened branch removed it,
// so the path falls behind the auth boundary: an anonymous request gets 401, never the file.
await route('GET', '/uploads/:file', 'public', { vulnerable: 200, hardened: 401 },
  () => http('GET', `${ORIGIN}/api/v1/uploads/${encodeURIComponent(doc.storedName)}`));

// ---- Compliance ----------------------------------------------------------------------------
const held = async (memo) => {
  const id = await startTransfer('ayesha', PHONES.usman, 120_000, memo);
  await http('POST', `/transfers/${id}/confirm`, { token: await token('ayesha'), json: { otp: await otpFor(PEOPLE.ayesha, id) } });
  return id;
};
const c = { customerDenied: true };
await route('GET', '/compliance/queue', 'compliance', 200, (t) => http('GET', '/compliance/queue', T(t)), c);
const toApprove = await held('Route check approve');
await route('POST', '/compliance/transfers/:id/approve', 'compliance', 200,
  (t) => http('POST', `/compliance/transfers/${toApprove}/approve`, { ...T(t), json: {} }), c);
const toReject = await held('Route check reject');
await route('POST', '/compliance/transfers/:id/reject', 'compliance', 200,
  (t) => http('POST', `/compliance/transfers/${toReject}/reject`, { ...T(t), json: { reason: 'Route check rejection' } }), c);
await route('GET', '/compliance/disputes', 'compliance', 200, (t) => http('GET', '/compliance/disputes', T(t)), c);
await route('POST', '/compliance/transfers/:id/reverse', 'compliance', 200,
  (t) => http('POST', `/compliance/transfers/${sentId}/reverse`, { ...T(t), json: { reason: 'Customer error confirmed' } }), c);
await route('GET', '/compliance/kyc', 'compliance', 200, (t) => http('GET', '/compliance/kyc', T(t)), c);
await route('POST', '/compliance/kyc/:id/decision', 'compliance', 200,
  (t) => http('POST', `/compliance/kyc/${doc.id}/decision`, { ...T(t), json: { decision: 'APPROVED' } }), c);
await route('GET', '/compliance/users', 'compliance', 200, (t) => http('GET', '/compliance/users?q=Route', T(t)), c);
await route('POST', '/compliance/users/:id/freeze', 'compliance', 200,
  (t) => http('POST', `/compliance/users/${newUserId}/freeze`, { ...T(t), json: { frozen: true, reason: 'Route check' } }), c);
await http('POST', `/compliance/users/${newUserId}/freeze`, { token: await token('compliance'), json: { frozen: false, reason: 'Route check done' } });
await route('GET', '/compliance/audit-logs', 'compliance', 200, (t) => http('GET', '/compliance/audit-logs', T(t)), c);

// ---- Merchant and checkout -----------------------------------------------------------------
await route('GET', '/merchant/profile', 'merchant', 200, (t) => http('GET', '/merchant/profile', T(t)), c);
const link = await route('POST', '/merchant/payment-links', 'merchant', 201,
  (t) => http('POST', '/merchant/payment-links', { ...T(t), json: { amount: 2000, description: 'Route check link' } }), c);
await route('GET', '/merchant/payment-links', 'merchant', 200, (t) => http('GET', '/merchant/payment-links', T(t)), c);
const paid = await route('POST', '/checkout/:code/pay', 'usman', 201,
  (t) => http('POST', `/checkout/${link.body.link.code}/pay`, { ...T(t), json: {} }));
await route('GET', '/merchant/payments', 'merchant', 200, (t) => http('GET', '/merchant/payments', T(t)), c);
await route('POST', '/merchant/payments/:id/refunds', 'merchant', 201,
  (t) => http('POST', `/merchant/payments/${paid.body.payment.id}/refunds`, { ...T(t), json: { amount: 500 } }), c);
await route('PUT', '/merchant/payout-account', 'merchant', 200, (t) => http('PUT', '/merchant/payout-account', {
  ...T(t), json: { payoutIban: 'PK36SCBL0000001123456702', currentPassword: PASSWORD },
}), c);
await route('GET', '/merchant/settlements', 'merchant', 200, (t) => http('GET', '/merchant/settlements', T(t)), c);

// ---- Administration ------------------------------------------------------------------------
await route('GET', '/admin/users', 'admin', 200, (t) => http('GET', '/admin/users', T(t)), c);
await route('PATCH', '/admin/users/:id', 'admin', 200,
  (t) => http('PATCH', `/admin/users/${newUserId}`, { ...T(t), json: { dailyLimit: 30000 } }), c);
await route('GET', '/admin/audit-logs', 'admin', 200, (t) => http('GET', '/admin/audit-logs?action=TRANSFER', T(t)), c);
await route('GET', '/admin/vouchers', 'admin', 200, (t) => http('GET', '/admin/vouchers', T(t)), c);
const voucher = await route('POST', '/admin/vouchers', 'admin', 201, (t) => http('POST', '/admin/vouchers', {
  ...T(t), json: { code: `RC${stamp}`, percent: 10, maxCashback: 200, firstNPayments: 2 },
}), c);
await route('PATCH', '/admin/vouchers/:id', 'admin', 200,
  (t) => http('PATCH', `/admin/vouchers/${voucher.body.voucher?.id ?? 1}`, { ...T(t), json: { active: false } }), c);
await route('POST', '/admin/settlements/run', 'admin', 200, (t) => http('POST', '/admin/settlements/run', T(t)), c);

// ---- Result --------------------------------------------------------------------------------
const failed = rows.filter((r) => !r.ok).length;
const out = { label, base: BASE, ranAt: new Date().toISOString(), routes: rows.length, passed: rows.length - failed, rows };
writeFileSync(new URL(`./results/routes-${label}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
writeFileSync(new URL(`./results/routes-${label}-http.json`, import.meta.url), JSON.stringify(trace.log, null, 1) + '\n');
console.log(`\n${rows.length - failed}/${rows.length} routes behaved as expected`);
process.exitCode = failed ? 1 : 0;
