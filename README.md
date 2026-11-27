# KhaataPay — CY-351 Web Application Security Semester Project

Peer-to-peer PKR wallet and merchant settlement platform built in two states:

- `vulnerable` — complete product with deliberately introduced, documented weaknesses.
- `hardened` — the same product after the corresponding controls are applied.

> **Lab safety:** the `vulnerable` branch is intentionally insecure. Run it only on the local Docker network. The Compose file binds exposed ports to `127.0.0.1`; do not change that or deploy this branch publicly.

## Team — BSCYS-F23-B

| Member | Reg. No | Role | Primary ownership |
|---|---|---|---|
| Brooj Nasir | 231283 | Team lead | Identity/session, compliance, admin, audit, report integration |
| Kumail Zaidi | 231351 | Member | Wallet/ledger, transfers, merchant, frontend, infrastructure |

## Phase 1 implementation

The Week 11 skeleton is live on `vulnerable`:

- registration and login;
- access JWT + refresh JWT session lifecycle and logout;
- four roles: customer, merchant, compliance officer and platform admin;
- wallet balance and searchable statement;
- recipient lookup and OTP-confirmed P2P transfer workflow;
- compliance hold for transfers above PKR 100,000;
- merchant profile, compliance queue and admin user/audit screens;
- PostgreSQL schema, migration and fictitious seed data;
- Redis-backed 5-minute transfer OTPs;
- audit/activity logging;
- React SPA consumed through an nginx reverse proxy.

Phase 2 adds KYC file upload, payment links, payouts, refunds, vouchers, disputes, compliance decisions and the remaining planned weaknesses.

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
| Orchestration | Docker Compose; one-shot migration job plus five runtime services |

## Run locally

Prerequisite: Docker Desktop with Compose.

Use current Chrome, Edge or Firefox. The local lab uses `Secure; SameSite=None` session cookies for the planned cross-site checkout flow; Safari/WebKit may reject those cookies on plain HTTP localhost.

```powershell
cd D:\cy351
git switch vulnerable
Copy-Item .env.example .env
docker compose up --build
```

First startup runs the non-exposed migration job, then the API idempotently loads the seed. Open:

| Surface | URL |
|---|---|
| KhaataPay SPA | http://localhost:8080 |
| API health | http://localhost:8080/api/v1/health |
| Mailpit OTP inbox | http://localhost:8025 |
| Direct API (debug) | http://localhost:4000/api/v1 |
| PostgreSQL (debug) | `localhost:5432`, database/user/password `khaatapay`/`khaata`/`khaata` |

Stop with `docker compose down`. To erase the database and reload the original seed, use `docker compose down -v`, then start again.

## Seed accounts

All identities and financial details are fictitious. Every account uses password **`Khaata@2026`**.

| Role | Login | Name / purpose |
|---|---|---|
| Admin | `admin@khaatapay.local` | Sana Malik — user and audit console |
| Compliance | `compliance@khaatapay.local` | Hamza Qureshi — high-value review queue |
| Merchant | `merchant@khaatapay.local` | Bilal Ahmed — Bilal Chai Corner |
| Customer | `ayesha@example.pk` or `03001234567` | Ayesha Khan — funded tier-2 wallet |
| Customer | `usman@example.pk` | Usman Tariq — tier-1 wallet |
| Customer | `fatima@example.pk` | Fatima Raza — tier-1 wallet |
| Customer | `ali@example.pk` | Ali Hassan — empty, pending-KYC wallet |

## Current API surface

| Auth | Method and route | Purpose |
|---|---|---|
| Public | `POST /api/v1/auth/register` | Create customer/merchant and wallet |
| Public | `POST /api/v1/auth/login` | Issue access + refresh tokens |
| Public | `POST /api/v1/auth/refresh` | Refresh access token |
| Public | `POST /api/v1/auth/logout` | Clear session cookies |
| Any role | `GET /api/v1/me` | Own profile and wallet |
| Any role | `PATCH /api/v1/me` | Update profile |
| Any role | `GET /api/v1/me/activity` | Own activity log |
| Any role | `GET /api/v1/users/lookup?phone=` | Resolve transfer recipient |
| Any role | `GET /api/v1/wallets/me` | Wallet balance |
| Any role | `GET /api/v1/transactions?q=&sort=&dir=&page=` | Statement search |
| Any role | `GET /api/v1/transactions/:id` | Transaction receipt |
| Any role | `POST /api/v1/transfers` | Start transfer and send OTP |
| Any role | `POST /api/v1/transfers/:id/confirm` | Confirm or hold transfer |
| Any role | `POST /api/v1/transfers/:id/cancel` | Cancel pending transfer |
| Any role | `GET /api/v1/transfers` / `GET /api/v1/transfers/:id` | Own transfers |
| Merchant | `GET /api/v1/merchant/profile` | Merchant profile |
| Compliance | `GET /api/v1/compliance/queue` | Held high-value transfers |
| Staff guard | `GET /api/v1/admin/users` | User administration list |
| Staff guard | `PATCH /api/v1/admin/users/:id` | Role, status, tier and limit |
| Staff guard | `GET /api/v1/admin/audit-logs` | Full audit log |

The SPA uses httpOnly cookies. External clients may send the returned access token as `Authorization: Bearer <token>`.

## Intentional weaknesses already live

Every planted flaw has a `VULN: Vxx` marker at its code location.

| ID | Skeleton location |
|---|---|
| V01 | Weak hard-coded HS256 secret; token role trusted without DB lookup |
| V02 | Stateless, reusable 30-day refresh JWT; logout only clears cookies |
| V04 | No login or four-digit transfer-OTP rate limit / attempt counter |
| V05 | BOLA on sequential `GET /transactions/:id` receipts |
| V06 | Admin guard admits every non-customer role |
| V08 | Mass assignment on `PATCH /me` |
| V09 | Recipient lookup exposes the complete user row, including password hash and CNIC |
| V10 | PostgreSQL injection in raw statement search/filter/sort |
| V11 | Stored XSS sink in the compliance queue's transfer memo |
| V14 | Credentialed CORS reflects any Origin |
| V16 | Check-then-act transfer settlement without transaction, lock or idempotency |

These are intentional lab conditions, not accidental omissions. The hardened branch will contain the clean-cut controls and proof that the same requests fail.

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
api/                  Express API, Prisma schema/migration/seed
web/                  React SPA and nginx configuration
docker-compose.yml    PostgreSQL, Redis, Mailpit, API and web
.env.example          Non-secret local defaults
```

Submission documents remain outside the repository and are ignored by Git.

## Ethics

Testing is limited to this local deployment. All seed data is fictitious. Do not test any university, third-party or production system without explicit written permission.
