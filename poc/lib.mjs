// Shared helpers for the Finora proof-of-concept runner. Node 20+ (global fetch, FormData).
import crypto from 'node:crypto';

export const BASE = process.env.FINORA_BASE ?? 'http://localhost:8080/api/v1';
export const MAILPIT = process.env.MAILPIT ?? 'http://127.0.0.1:8025/api/v1';
export const PASSWORD = 'Finora@2026';
export const EVIL_ORIGIN = 'http://127.0.0.1:9000';

export const PEOPLE = {
  admin: 'admin@finora.local',
  compliance: 'compliance@finora.local',
  merchant: 'merchant@finora.local',
  ayesha: 'ayesha@example.pk',
  usman: 'usman@example.pk',
  fatima: 'fatima@example.pk',
  ali: 'ali@example.pk',
};
/** Every http() call is appended here, tagged with the finding being run (set by run-pocs.mjs).
 *  The runner saves it as poc/results/<label>-http.json: the raw requests and responses behind
 *  each result, used for the evidence panels in the reports. */
export const trace = { id: null, log: [] };
const KEEP_REQ = ['authorization', 'cookie', 'origin', 'content-type'];
const KEEP_RES = ['content-type', 'access-control-allow-origin', 'access-control-allow-credentials', 'content-security-policy', 'content-disposition', 'x-content-type-options', 'retry-after'];

/** One HTTP call. Returns { status, headers, body, ms }. Never throws on HTTP errors. */
export async function http(method, path, { token, json, form, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  if (raw !== undefined) body = raw;
  const t0 = Date.now();
  const res = await fetch(path.startsWith('http') ? path : BASE + path, { method, headers: h, body, redirect: 'manual' });
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch { /* keep text */ }
  const out = { status: res.status, headers: Object.fromEntries(res.headers), setCookie: res.headers.getSetCookie?.() ?? [], body: parsed, ms: Date.now() - t0 };
  const reqHeaders = Object.fromEntries(Object.entries(h).filter(([k]) => KEEP_REQ.includes(k.toLowerCase())));
  const resHeaders = Object.fromEntries(Object.entries(out.headers).filter(([k]) => KEEP_RES.includes(k)));
  if (out.setCookie.length) resHeaders['set-cookie'] = out.setCookie;
  trace.log.push({
    id: trace.id, method, path: path.replace(BASE, ''), reqHeaders,
    reqBody: form ? '(multipart form)' : (json ?? raw ?? null),
    status: out.status, resHeaders, resBody: typeof parsed === 'string' ? parsed.slice(0, 4000) : parsed, ms: out.ms,
  });
  return out;
}
const sessions = new Map();
export async function login(who, password = PASSWORD) {
  const r = await http('POST', '/auth/login', { json: { identifier: PEOPLE[who] ?? who, password } });
  if (r.status !== 200) throw new Error(`login ${who} -> ${r.status} ${JSON.stringify(r.body)}`);
  sessions.set(who, r.body);
  return r.body; // { user, accessToken, refreshToken }
}
export const token = async (who) => (sessions.get(who) ?? (await login(who))).accessToken;
/** Drops a cached session that a test has deliberately ended (logout, password reset). */
export const forget = (who) => sessions.delete(who);

/** Latest Mailpit message to `to` whose subject contains `subject`; returns its text. */
export async function mail(to, subject, after = 0) {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to}`)}&limit=20`)).json();
    const m = list.messages?.find((x) => x.Subject.includes(subject) && Date.parse(x.Created) >= after);
    if (m) return (await (await fetch(`${MAILPIT}/message/${m.ID}`)).json()).Text;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no mail "${subject}" for ${to}`);
}

export async function otpFor(email, transferId) {
  const text = await mail(email, `transfer #${transferId}`);
  return text.match(/is (\d{4})/)[1];
}

export function hs256(payload, secret) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export function jwtParts(t) {
  const [h, p, s] = t.split('.');
  return { header: JSON.parse(Buffer.from(h, 'base64url')), payload: JSON.parse(Buffer.from(p, 'base64url')), signingInput: `${h}.${p}`, sig: s };
}

export const balance = async (who) => Number((await http('GET', '/wallets/me', { token: await token(who) })).body.wallet.balance);

/** Starts a transfer and returns its id (status PENDING_OTP). */
export async function startTransfer(who, recipientPhone, amount, memo) {
  const r = await http('POST', '/transfers', { token: await token(who), json: { recipientPhone, amount, memo } });
  if (r.status !== 201) throw new Error(`transfer ${who} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.transfer.id;
}

export async function sendAndConfirm(who, recipientPhone, amount, memo) {
  const id = await startTransfer(who, recipientPhone, amount, memo);
  const otp = await otpFor(PEOPLE[who], id);
  const r = await http('POST', `/transfers/${id}/confirm`, { token: await token(who), json: { otp } });
  return { id, status: r.status, transfer: r.body.transfer, body: r.body };
}

export const PHONES = { ayesha: '03001234567', usman: '03111234567', fatima: '03211234567', ali: '03331234567', compliance: '03000000002', merchant: '03000000003' };
