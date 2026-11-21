# KhaataPay — CY-351 Web Application Security Semester Project (Fall 2026)

Peer-to-peer digital wallet and merchant settlement platform, built twice:

- **Vulnerable version** — complete application with deliberately introduced, documented security flaws (V01–V18).
- **Hardened version** — the same application with mitigations applied; the same attacks must fail.

> ⚠️ The `vulnerable` branch is intentionally insecure. Run it only inside the local Docker Compose lab network. Never expose it to the internet or any shared network.

## Team — BSCYS-F23-B

| Member | Reg. No | Role | Primary ownership |
|---|---|---|---|
| Brooj Nasir | 231283 | Team lead | Identity & session, compliance, admin, audit log, report |
| Kumail Zaidi | 231351 | Member | Wallet & ledger, transfers, merchant, KYC uploads, frontend shell, infrastructure |

## Domain

Customers hold PKR wallets and send transfers by phone number. Merchants accept payments through payment links and an embeddable checkout widget, issue refunds and receive daily settlements to an IBAN. Compliance officers review KYC documents and hold transfers above PKR 100,000. Platform admins manage users, limits, vouchers and the audit trail.

Roles: `customer`, `merchant`, `compliance`, `admin`.

## Architecture

| Component | Technology |
|---|---|
| API | Node.js 22, Express 5, TypeScript, Prisma (+ raw SQL), REST `/api/v1` with OpenAPI 3.1 |
| Web | React 18, Vite, TypeScript |
| Database | PostgreSQL 16 |
| Cache / state | Redis 7 (OTP, rate limits, refresh tokens, idempotency keys) |
| Files | Upload volume `/data/uploads` (KYC documents) |
| Lab services | Nginx reverse proxy, Mailpit (mail), `attacker-site` (PoC origin) |
| Orchestration | Docker Compose |

Modules: M1 Identity & Session · M2 Wallet & Ledger · M3 Transfers & Settlement · M4 Merchant · M5 KYC Documents · M6 Compliance Review · M7 Admin Console · M8 Vouchers & Cashback · M9 Audit Log.

## Branch strategy

| Branch / tag | Purpose |
|---|---|
| `main` | Project overview and repository conventions. |
| `vulnerable` | Runnable app with intentional flaws. Built via `feat/<module>` branches merged by reviewed PR. Every flaw is marked `// VULN: Vxx`. |
| `hardened` | Branched from tag `vuln-v1.0` after Phase 2. One commit per mitigation: `fix(Vxx): …`, so `git diff vulnerable..hardened` is exactly the mitigation set. Later functional changes land on `vulnerable` first, then merge forward. |
| Tags | `phase0-scope`, `phase1-skeleton`, `vuln-v1.0`, `vuln-v2.0`, `hardened-v1.0` |

Rules:

- Conventional commits (`feat:`, `fix(Vxx):`, `docs:`, `test:`, `chore:`), small and progressive, by both members.
- Each PR is reviewed by the other member; both members must be able to explain all code.
- No real secrets committed; use `.env.example`. The only hard-coded secret is the intentional V01 flaw on `vulnerable`.
- No force-push on `vulnerable` or `hardened`.

## Planned layout (`vulnerable` / `hardened`)

```text
api/            Express API (src/modules/<module>, src/middleware, prisma/)
web/            React SPA (src/features/<role-or-module>)
attacker-site/  Static PoC pages for CORS / CSRF / XSS demonstrations
infra/          nginx config, seed data
tests/          Postman/Newman PoC collections, Vitest + Supertest
docker-compose.yml
.env.example
```

## Running

Run instructions for both versions are added with the Phase 1 skeleton (`docker compose up --build` on the `vulnerable` or `hardened` branch).

## Ethics

Testing is limited to our own local deployment. All seed data (names, phones, CNICs, IBANs) is fictitious. No third-party, university or production system is tested.
