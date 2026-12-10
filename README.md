# Finora — CY-351 Web Application Security Semester Project

Peer-to-peer PKR wallet and merchant settlement platform built in two states:

- `vulnerable` — complete product with deliberately introduced, documented weaknesses.
- `hardened` — the same product after the corresponding controls are applied.

> **This is the `hardened` branch.** All 18 intentional weaknesses from `vulnerable` are fixed here, one `fix(Vxx)` commit each. The `vulnerable` branch must still only run on the local Docker network; this branch keeps the same `127.0.0.1` port bindings.

## Team — BSCYS-F23-B

| Member | Reg. No | Role | Primary ownership |
|---|---|---|---|
| Brooj Nasir | 231283 | Team lead | Identity/session, compliance, admin, audit, report integration |
| Kumail Zaidi | 231351 | Member | Wallet/ledger, transfers, merchant, frontend, infrastructure |

## What the application does

| Module | Live functionality |
|---|---|
| M1 Identity & session | Registration, login, access + refresh JWT, logout, password reset by e-mail link, 4-digit transfer OTP |
| M2 Wallet & ledger | PKR wallet per user, double-entry ledger, searchable statement, 90-day CSV export, KYC-tier daily limits |
| M3 Transfers | P2P transfer by phone, OTP confirmation, compliance hold above PKR 100,000, cancel, dispute, reversal |
| M4 Merchant | Payment links and hosted checkout (`/pay/:code`), partial refunds, payout IBAN, daily settlement + report |
| M5 KYC documents | Multipart upload of CNIC front/back, selfie, utility bill with CNIC number and issue date |
| M6 Compliance | Approve/reject held transfers, reverse disputed transfers, approve/reject KYC (raises tier), freeze/unfreeze |
| M7 Admin | User role/status/tier/limit management, voucher campaigns, manual settlement run |
| M8 Vouchers | Cashback codes on a customer's first N merchant payments, booked through the ledger |
| M9 Audit | Append-only security events; own activity for users, filtered view for compliance, full log for admin |

## Architecture

| Component | Technology / responsibility |
|---|---|
| Web | React 18 + Vite + TypeScript; role-aware SPA |
| Reverse proxy | nginx; serves the SPA and proxies `/api` on the same origin |
| API | Node.js 22, Express 5, TypeScript; REST under `/api/v1` |
| Data access | Prisma 6 plus intentional raw SQL in statement search |
| Primary store | PostgreSQL 16 — users, wallets, ledger, transfers, merchant profiles, audit logs |
| Ephemeral store | Redis 7 — transfer OTPs |
| Lab mail | Mailpit — catches OTP e-mails locally |
| Orchestration | Docker Compose; one-shot migration job, five runtime services and a lab "attacker" site |

## Run locally

Prerequisite: Docker Desktop with Compose.

Use current Chrome, Edge or Firefox. Session cookies are `Secure; SameSite=Lax`; browsers accept Secure cookies on `http://localhost`.

```powershell
cd D:\cy351
git switch hardened
Copy-Item .env.example .env
# Required: set JWT_SECRET in .env to at least 32 random bytes, for example:
#   [Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }))
docker compose up --build
```

The API refuses to start without `JWT_SECRET` (fix for V01).

First startup runs the non-exposed migration job, then the API idempotently loads the seed. Open:

| Surface | URL |
|---|---|
| Finora SPA | http://localhost:8080 |
| API health | http://localhost:8080/api/v1/health |
| Mailpit OTP / reset inbox | http://localhost:8025 |
| Lab attacker site (PoC pages) | http://localhost:9000 (same *site* as the app, other port) and http://127.0.0.1:9000 (different site) |
| Direct API (debug) | http://localhost:4000/api/v1 |
| PostgreSQL (debug) | `localhost:5432`, database/user/password `finora`/`finora`/`finora` |

Stop with `docker compose down`. To erase the database and reload the original seed, use `docker compose down -v`, then start again.

## Seed accounts

All identities and financial details are fictitious. Every account uses password **`Finora@2026`**.

| Role | Login | Name / purpose |
|---|---|---|
| Admin | `admin@finora.local` | Sana Malik — user and audit console |
| Compliance | `compliance@finora.local` | Hamza Qureshi — high-value review queue |
| Merchant | `merchant@finora.local` | Bilal Ahmed — Bilal Chai Corner |
| Customer | `ayesha@example.pk` or `03001234567` | Ayesha Khan — funded tier-2 wallet |
| Customer | `usman@example.pk` | Usman Tariq — tier-1 wallet |
| Customer | `fatima@example.pk` | Fatima Raza — tier-1 wallet |
| Customer | `ali@example.pk` | Ali Hassan — empty, pending-KYC wallet with two KYC documents awaiting review |

Seed extras: payment link `chai-catering` (PKR 10,000) already paid once by Ayesha, voucher `CHAI20` (20 % cashback up to PKR 500 on the first 3 payments).

## Proof-of-concept runner

Every finding has an automated proof of concept. Requires Node.js 20+ on the host; nothing to install.

```powershell
docker compose down -v; docker compose up -d --build   # fresh seed (needs JWT_SECRET in .env, see .env.example)
node poc/run-pocs.mjs hardened                         # same attacks; writes poc/results/hardened.json (0/18 exploited)
node poc/smoke.mjs                                     # 17 normal business flows; must all pass on both branches
node poc/routes.mjs hardened                           # all 51 routes: role, expected vs actual status (51/51)
node poc/c1-setup.mjs                                  # C1: plant the memo payload, open the review queue as compliance,
node poc/c1-check.mjs <transferId>                     #     then confirm the transfer is still PENDING_REVIEW
```

Browser proofs (C1, C3, V12, V14, V15) use the pages under `poc/attacker/` and `poc/payloads/`. Screenshots: `poc/evidence/*.png` (vulnerable) and `poc/evidence/hardened-*.png`, including `hardened-ui-*.png` of the fixes as a normal user sees them.

## API surface

| Auth | Method and route | Purpose |
|---|---|---|
| Public | `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout` | Account and session lifecycle |
| Public | `POST /api/v1/auth/forgot-password`, `/reset-password` | Password reset by e-mailed link |
| Public | `GET /api/v1/checkout/:code` | Payment-link details for the checkout page |
| Removed | `GET /api/v1/uploads/:file` | Was public on the vulnerable branch (V15); now behind auth, so anonymous calls get 401. Files are served only by `/kyc/documents/:id/file`. |
| Any role | `GET`/`PATCH /api/v1/me`, `GET /api/v1/me/activity` | Profile and own activity |
| Any role | `GET /api/v1/users/lookup?phone=` | Resolve transfer recipient |
| Any role | `GET /api/v1/wallets/me` | Wallet balance |
| Any role | `GET /api/v1/transactions?q=&sort=&dir=&page=`, `/transactions/export.csv`, `/transactions/:id` | Statement, CSV, receipt |
| Any role | `POST /api/v1/transfers`, `/transfers/:id/confirm`, `/cancel`, `/dispute`; `GET /transfers[/:id]` | Transfer workflow |
| Any role | `POST /api/v1/kyc/documents` (multipart), `GET /kyc/documents`, `GET /kyc/documents/:id/file` | KYC upload and download |
| Customer | `POST /api/v1/checkout/:code/pay` | Pay a link from the wallet, optional voucher |
| Merchant | `GET /merchant/profile`, `GET`/`POST /merchant/payment-links`, `GET /merchant/payments`, `POST /merchant/payments/:id/refunds`, `PUT /merchant/payout-account`, `GET /merchant/settlements` | Merchant console |
| Compliance | `GET /compliance/queue`, `POST /compliance/transfers/:id/approve` and `/reject`, `GET /compliance/disputes`, `POST /compliance/transfers/:id/reverse`, `GET /compliance/kyc`, `POST /compliance/kyc/:id/decision`, `GET /compliance/users`, `POST /compliance/users/:id/freeze`, `GET /compliance/audit-logs` | Review and AML work |
| Admin | `GET /admin/users`, `PATCH /admin/users/:id`, `GET /admin/audit-logs`, `GET`/`POST`/`PATCH /admin/vouchers`, `POST /admin/settlements/run` | Administration (admin role only, fix for V06) |

The SPA uses httpOnly cookies. External clients may send the returned access token as `Authorization: Bearer <token>`.

## Weaknesses and their fixes

| ID | Weakness on `vulnerable` | Fix on `hardened` |
|---|---|---|
| V01 | Weak hard-coded HS256 secret; role trusted from the token | `JWT_SECRET` ≥ 32 bytes from env; algorithms/issuer/audience pinned; role and status loaded from DB per request |
| V02 | Stateless refresh JWT survives logout and reset | Redis sessions; opaque rotating refresh tokens stored hashed; reuse kills the session; logout/reset/freeze revoke |
| V03 | Predictable, reusable reset token; e-mail enumeration | 32-byte random token, SHA-256 in Redis, 15-min TTL, single use; generic response |
| V04 | No attempt limits | Per-account and per-IP login limits; 5 wrong OTPs cancel the transfer; reset-request limits |
| V05 | BOLA on receipts and KYC files | Shared `authorize()` owner/staff check; 404 on refusal; file views audited |
| V06 | Admin guard admits all non-customers | `requireRole('admin')` allow-list |
| V07 | No maker-checker or state check on approve | Only `PENDING_REVIEW`; parties to the transfer refused; conditional claim |
| V08 | Mass assignment on `PATCH /me` | Strict zod allow-list (fullName, email) |
| V09 | Lookup returns CNIC and password hash | Masked name only; 30 lookups/hour |
| V10 | SQL injection in statement search | Tagged `$queryRaw` parameters; allow-listed ORDER BY fragments |
| V11 | Memo rendered as HTML | Rendered as text with safe links; strict CSP from nginx |
| V12 | `?return=` → `location.href` | http(s) on the merchant's registered origin only |
| V13 | CSRF on payout IBAN | SameSite=Lax; JSON only; no `_method`; Origin check on writes; password re-entry + e-mail notice |
| V14 | CORS reflects any origin | Exact first-party origin only |
| V15 | Unsafe upload served from the app origin | Magic-byte check (JPEG/PNG/PDF), 5 MB cap, UUID names, no static serving, attachment + nosniff + sandbox CSP |
| V16 | Settlement race | One transaction; transfer and wallet rows locked; state re-checked; `CHECK (balance >= 0)` |
| V17 | Refunds not cumulative | Capped at amount − refunded; payment row locked |
| V18 | Per-transfer review threshold | Rolling 24-hour sender→recipient aggregate |

Chains C1, C2 and C3 are broken at more than one link. Residual risks and trade-offs are discussed in the report.

## Branch strategy

| Branch / tag | Purpose |
|---|---|
| `main` | Project overview and repository conventions |
| `vulnerable` | Runnable app with intentional weaknesses; Phase 1 tag: `phase1-skeleton` |
| `hardened` | Branches from `vuln-v1.0` after Phase 2; one `fix(Vxx): …` commit per mitigation |
| Final tags | `vuln-v2.0` and `hardened-v1.0` |

Use small conventional commits. Each member reviews the other's module and must be able to defend every code path in the viva.

## Repository layout

```text
api/                  Express API, Prisma schema/migrations/seed
web/                  React SPA and nginx configuration
poc/                  Proof-of-concept runner, attacker pages, payloads, results and screenshots
docker-compose.yml    PostgreSQL, Redis, Mailpit, API, web and the lab attacker site
.env.example          Non-secret local defaults
```

Submission documents remain outside the repository and are ignored by Git.

## Ethics

Testing is limited to this local deployment. All seed data is fictitious. Do not test any university, third-party or production system without explicit written permission.
