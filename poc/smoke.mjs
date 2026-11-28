#!/usr/bin/env node
// Functional regression: the normal business flows every role depends on. Must pass on BOTH
// branches — hardening that breaks a legitimate flow is a failed fix.
//   node poc/smoke.mjs        (fresh seed recommended)
import { PASSWORD, PEOPLE, PHONES, balance, http, sendAndConfirm, token } from './lib.mjs';

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}  ${err.message}`);
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

await check('every role can sign in and load /me', async () => {
  for (const who of ['admin', 'compliance', 'merchant', 'ayesha', 'usman']) {
    const r = await http('GET', '/me', { token: await token(who) });
    expect(r.status === 200, `${who} /me -> ${r.status}`);
  }
});
await check('recipient lookup shows a name', async () => {
  const r = await http('GET', `/users/lookup?phone=${PHONES.fatima}`, { token: await token('usman') });
  expect(r.status === 200 && r.body.user.fullName.startsWith('Fatima'), JSON.stringify(r.body));
  return r.body.user.fullName;
});
await check('small P2P transfer settles with the e-mailed OTP', async () => {
  const before = await balance('usman');
  const t = await sendAndConfirm('usman', PHONES.fatima, 500, 'Lunch');
  expect(t.transfer?.status === 'SETTLED', JSON.stringify(t.body));
  expect((await balance('usman')) === before - 500, 'balance not debited once');
});
await check('statement search and sort by amount', async () => {
  const r = await http('GET', '/transactions?q=Rent&sort=le.amount&dir=ASC', { token: await token('ayesha') });
  expect(r.status === 200 && r.body.transactions.length > 0, `status ${r.status}`);
});
await check('statement CSV export', async () => {
  const r = await http('GET', '/transactions/export.csv', { token: await token('ayesha') });
  expect(r.status === 200 && String(r.body).startsWith('Date,Description'), `status ${r.status}`);
});
await check('own receipt readable', async () => {
  const r = await http('GET', '/transactions/1', { token: await token('ayesha') });
  expect(r.status === 200, `status ${r.status}`);
});
await check('profile name change', async () => {
  const r = await http('PATCH', '/me', { token: await token('usman'), json: { fullName: 'Usman Tariq' } });
  expect(r.status === 200, `status ${r.status} ${JSON.stringify(r.body)}`);
});
let docId;
await check('KYC: upload a PNG, owner can download it', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const f = new FormData();
  f.append('docType', 'SELFIE');
  f.append('cnicNumber', '37405-5678901-7');
  f.append('file', new Blob([png], { type: 'image/png' }), 'selfie.png');
  const up = await http('POST', '/kyc/documents', { token: await token('ali'), form: f });
  expect(up.status === 201, `upload ${up.status} ${JSON.stringify(up.body)}`);
  docId = up.body.document.id;
  const dl = await http('GET', `/kyc/documents/${docId}/file`, { token: await token('ali') });
  expect(dl.status === 200, `download ${dl.status}`);
});
await check('compliance: open and approve the KYC document', async () => {
  const t = await token('compliance');
  expect((await http('GET', `/kyc/documents/${docId}/file`, { token: t })).status === 200, 'officer cannot view');
  const r = await http('POST', `/compliance/kyc/${docId}/decision`, { token: t, json: { decision: 'APPROVED' } });
  expect(r.status === 200, `decision ${r.status}`);
});
await check('high-value transfer is held, then approved by an officer', async () => {
  const held = await sendAndConfirm('ayesha', PHONES.usman, 120_000, 'Car down payment https://example.pk/invoice/77');
  expect(held.transfer?.status === 'PENDING_REVIEW', JSON.stringify(held.body));
  const r = await http('POST', `/compliance/transfers/${held.id}/approve`, { token: await token('compliance'), json: {} });
  expect(r.body.transfer?.status === 'SETTLED', `${r.status} ${JSON.stringify(r.body)}`);
});
await check('dispute and reversal', async () => {
  const t = await sendAndConfirm('usman', PHONES.fatima, 300, 'Wrong number');
  const d = await http('POST', `/transfers/${t.id}/dispute`, { token: await token('usman'), json: { reason: 'Sent to the wrong number' } });
  expect(d.status === 200, `dispute ${d.status}`);
  const r = await http('POST', `/compliance/transfers/${t.id}/reverse`, { token: await token('compliance'), json: { reason: 'Customer error confirmed' } });
  expect(r.body.transfer?.status === 'REVERSED', `${r.status} ${JSON.stringify(r.body)}`);
});
let code;
await check('merchant creates a payment link', async () => {
  const r = await http('POST', '/merchant/payment-links', { token: await token('merchant'), json: { amount: 2000, description: 'Chai for 8' } });
  expect(r.status === 201, `status ${r.status}`);
  code = r.body.link.code;
});
let paymentId;
await check('customer pays the link with voucher CHAI20', async () => {
  const r = await http('POST', `/checkout/${code}/pay`, { token: await token('usman'), json: { voucherCode: 'CHAI20' } });
  expect(r.status === 201 && Number(r.body.cashback) === 400, `${r.status} ${JSON.stringify(r.body)}`);
  paymentId = r.body.payment.id;
});
await check('merchant partial refund within the paid amount', async () => {
  const r = await http('POST', `/merchant/payments/${paymentId}/refunds`, { token: await token('merchant'), json: { amount: 500 } });
  expect(r.status === 201, `${r.status} ${JSON.stringify(r.body)}`);
});
await check('merchant changes payout IBAN (first-party request)', async () => {
  const r = await http('PUT', '/merchant/payout-account', {
    token: await token('merchant'),
    json: { payoutIban: 'PK36SCBL0000001123456702', currentPassword: PASSWORD },
  });
  expect(r.status === 200, `${r.status} ${JSON.stringify(r.body)}`);
});
await check('admin: voucher campaign and settlement run', async () => {
  const t = await token('admin');
  const v = await http('POST', '/admin/vouchers', { token: t, json: { code: `EID${Date.now() % 100000}`, percent: 10, maxCashback: 200, firstNPayments: 2 } });
  expect(v.status === 201, `voucher ${v.status}`);
  const s = await http('POST', '/admin/settlements/run', { token: t });
  expect(s.status === 200 && s.body.payouts.length === 1, `settlement ${s.status} ${JSON.stringify(s.body)}`);
});
await check('session refresh and logout', async () => {
  const s = (await http('POST', '/auth/login', { json: { identifier: PEOPLE.fatima, password: PASSWORD } })).body;
  const r = await http('POST', '/auth/refresh', { json: { refreshToken: s.refreshToken } });
  expect(r.status === 200, `refresh ${r.status}`);
  const out = await http('POST', '/auth/logout', { token: r.body.accessToken, json: { refreshToken: r.body.refreshToken } });
  expect(out.status === 204, `logout ${out.status}`);
});

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} functional checks passed`);
process.exitCode = failed ? 1 : 0;
