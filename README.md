# Finora — CY-351 Web Application Security Semester Project

Peer-to-peer PKR wallet and merchant settlement platform built in two states:

- `vulnerable` — complete product with deliberately introduced, documented weaknesses.
- `hardened` — the same product after the corresponding controls are applied.

> **Lab safety:** the `vulnerable` branch is intentionally insecure. Run it only on the local Docker network. The Compose file binds exposed ports to `127.0.0.1`; do not change that or deploy this branch publicly.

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

Use current Chrome, Edge or Firefox. The local lab uses `Secure; SameSite=None` session cookies for the planned cross-site checkout flow; Safari/WebKit may reject those cookies on plain HTTP localhost. The cross-site browser proofs (C3, V14) need third-party cookies allowed, which is Chrome's default; a profile set to block third-party cookies stops them for reasons unrelated to the app.

```powershell
cd D:\cy351
git switch vulnerable
Copy-Item .env.example .env
docker compose up --build
```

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
docker compose down -v; docker compose up -d --build   # fresh seed: several PoCs move money
node poc/run-pocs.mjs vulnerable                       # 17 findings + chain C2 -> poc/results/vulnerable.json
node poc/run-pocs.mjs vulnerable V10,V16               # selected findings only
node poc/smoke.mjs                                     # 17 legitimate business flows
node poc/routes.mjs vulnerable                         # all 51 routes: role, expected vs actual status -> poc/results/routes-vulnerable.json
node poc/c1-setup.mjs                                  # C1: plant the memo payload, then open the review queue as compliance
```

Browser proofs (C1 memo-to-money, C3 payout hijack, V12 checkout redirect, V14 cross-origin read, V15 uploaded HTML) use the pages under `poc/attacker/` and `poc/payloads/`. Screenshots from our runs are in `poc/evidence/`.

## API surface

| Auth | Method and route | Purpose |
|---|---|---|
| Public | `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout` | Account and session lifecycle |
| Public | `POST /api/v1/auth/forgot-password`, `/reset-password` | Password reset by e-mailed link |
| Public | `GET /api/v1/checkout/:code` | Payment-link details for the checkout page |
| Public | `GET /api/v1/uploads/:file` | Uploaded KYC files (V15) |
| Any role | `GET`/`PATCH /api/v1/me`, `GET /api/v1/me/activity` | Profile and own activity |
| Any role | `GET /api/v1/users/lookup?phone=` | Resolve transfer recipient |
| Any role | `GET /api/v1/wallets/me` | Wallet balance |
| Any role | `GET /api/v1/transactions?q=&sort=&dir=&page=`, `/transactions/export.csv`, `/transactions/:id` | Statement, CSV, receipt |
| Any role | `POST /api/v1/transfers`, `/transfers/:id/confirm`, `/cancel`, `/dispute`; `GET /transfers[/:id]` | Transfer workflow |
| Any role | `POST /api/v1/kyc/documents` (multipart), `GET /kyc/documents`, `GET /kyc/documents/:id/file` | KYC upload and download |
| Customer | `POST /api/v1/checkout/:code/pay` | Pay a link from the wallet, optional voucher |
| Merchant | `GET /merchant/profile`, `GET`/`POST /merchant/payment-links`, `GET /merchant/payments`, `POST /merchant/payments/:id/refunds`, `PUT /merchant/payout-account`, `GET /merchant/settlements` | Merchant console |
| Compliance | `GET /compliance/queue`, `POST /compliance/transfers/:id/approve` and `/reject`, `GET /compliance/disputes`, `POST /compliance/transfers/:id/reverse`, `GET /compliance/kyc`, `POST /compliance/kyc/:id/decision`, `GET /compliance/users`, `POST /compliance/users/:id/freeze`, `GET /compliance/audit-logs` | Review and AML work |
| Staff guard | `GET /admin/users`, `PATCH /admin/users/:id`, `GET /admin/audit-logs`, `GET`/`POST`/`PATCH /admin/vouchers`, `POST /admin/settlements/run` | Administration |

The SPA uses httpOnly cookies. External clients may send the returned access token as `Authorization: Bearer <token>`.

## Intentional weaknesses (vulnerable branch)

Every planted flaw has a `VULN: Vxx` marker at its code location. `poc/run-pocs.mjs` exploits 17 of them (all except V12) plus chain C2 by script; V12, C1 and C3 are demonstrated in the browser.

| ID | Category | Weakness |
|---|---|---|
| V01 | Auth / session | Weak hard-coded HS256 secret; role trusted from the token |
| V02 | Auth / session | Stateless 30-day refresh JWT survives logout and password reset |
| V03 | Auth / session | Reset token = base64(userId:minute); no expiry, reusable; e-mail enumeration |
| V04 | Rate limiting | No attempt limit on login or the 4-digit transfer OTP |
| V05 | BOLA | Sequential receipts and KYC files readable by any user |
| V06 | BFLA | Admin guard admits every non-customer role |
| V07 | Context-based AC | Compliance approve: no maker-checker, no state check |
| V08 | Mass assignment | `PATCH /me` passes the body to the ORM |
| V09 | Data exposure | Recipient lookup returns CNIC and password hash |
| V10 | SQL injection | Raw statement search/sort concatenated into SQL |
| V11 | Stored XSS | Transfer memo rendered as HTML in the compliance queue |
| V12 | DOM XSS | Checkout `?return=` assigned to `location.href` |
| V13 | CSRF | SameSite=None cookie, form bodies, `_method` override, no token on payout IBAN change |
| V14 | CORS | Any Origin reflected with credentials |
| V15 | File upload | Client type trusted, original name kept (traversal), served from the app origin |
| V16 | Race condition | Settlement check-then-act without transaction or lock |
| V17 | Business logic (API-only) | Refunds checked per call, not cumulatively |
| V18 | Workflow bypass | Review threshold per transfer, not a rolling aggregate (structuring) |

Chains: **C1** memo-to-money (V11 → V07), **C2** phone number to account takeover (V09 → V05 → V03 → V02), **C3** cross-origin payout hijack (V14 → V13 → settlement).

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
