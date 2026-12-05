# Tablehouse — Restaurant Booking & Management Platform

**Tablehouse** — портфолио-проект платформы управления ресторанными бронированиями: гости выбирают время, а команда работает с бронями, залом и аналитикой. Технически интересны защита от двойного бронирования через Serializable-транзакции, роли OWNER/MANAGER/HOST и аналитика в часовом поясе ресторана.

Это не коммерческий продукт и не внедрение у реального ресторана. Проект собран на Next.js (Pages Router), React, TypeScript, PostgreSQL и Prisma; акцент — на серверной авторизации, конкурентно-безопасном бронировании, миграциях и воспроизводимом локальном запуске.

> **Live Demo:** <https://tablehouse-demo.vercel.app>
>
> **GitHub Repository:** <https://github.com/Dendru/restaurant-management-platform>

**Contents:** [Live Demo](#live-demo) · [Screenshots](#screenshots) ·
[Features](#features) · [Tech stack](#tech-stack) ·
[Architecture](#architecture-and-technical-decisions) ·
[Getting started](#getting-started) · [Limitations](#limitations)

## Live Demo

The Demo is an isolated portfolio environment with synthetic restaurant data.
It runs as a separate Vercel project and a separate PostgreSQL schema, so it
cannot read or write the Production database.

| | |
| --- | --- |
| Public booking page | <https://tablehouse-demo.vercel.app> |
| Staff admin panel | <https://tablehouse-demo.vercel.app/admin/login> |
| Demo access | Click **«Войти как демо»** on the login page |
| Role | `MANAGER`, read-only |

Open the [staff login page](https://tablehouse-demo.vercel.app/admin/login) and
press **«Войти как демо»**. The server signs you in with the configured demo
account, so there is no password to copy and no manual credentials to type.
Manual email/password login remains available for regular staff accounts.

The demo account is intentionally **read-only**. It can browse the dashboard,
reservations, the floor plan and analytics. Every mutation is rejected by the
server with `403 DEMO_READ_ONLY`, and the settings and staff sections are not
available at all. Hiding buttons in the UI is only a convenience; the API guard
is the real boundary.

The Demo data is reset every day at **03:00 Europe/Moscow** (00:00 UTC) by a
GitHub Actions workflow. The reset restores 27 synthetic reservations, 12
guests, 3 zones and 18 tables, and it keeps the same public demo account. The
demo password lives only in the Demo project's server-side environment and is
never sent to the browser.

Production is a separate deployment with its own database and owner account.
It is not part of the public portfolio presentation and is not linked here.

## Screenshots

All screenshots are taken from the deployed Demo with its canonical seed data.
The interface is in Russian.

**Public booking** — live availability for the selected date and party size,
followed by a three-step form with server-side validation.

![Public booking flow](docs/screenshots/01-public-booking.png)

**Admin overview** — today's bookings, status counters and the active read-only
notice for the demo account.

![Admin dashboard](docs/screenshots/05-admin-dashboard.png)

**Reservations** — status and date filters, guest contacts, assigned tables and
the read-only action state.

![Admin reservations](docs/screenshots/02-admin-reservations.png)

**Floor plan** — zones and tables on a persisted 1200 × 600 plan canvas, with
occupancy states and zoom controls.

![Floor plan](docs/screenshots/03-floor-plan.png)

**Analytics** — KPIs, daily dynamics, weekday and hour distribution for a
selected range, calculated in the restaurant's timezone.

![Analytics dashboard](docs/screenshots/04-analytics.png)

## Features

### Guest booking

- Availability search by date and party size, using the restaurant's opening
  hours, slot interval, table capacities and existing reservations.
- Three-step booking flow: time → contact details → review.
- Validation of name, phone, comment and party size on the client and the
  server; invalid or past dates are rejected with structured API errors.
- Confirmation screen with the reservation code.

### Reservations and business rules

- Automatic table assignment based on capacity.
- Overlap protection inside a `Serializable` transaction with retries on
  serialization and deadlock errors.
- `PENDING` requests hold a table only until `holdExpiresAt`; after that the
  slot becomes available again (`PENDING_HOLD_MINUTES`).
- Status transitions (`PENDING`, `CONFIRMED`, `CANCELLED`, `COMPLETED`,
  `NO_SHOW`) and table reassignment from the admin panel.
- Guest records are created and updated automatically from bookings; the
  reservation list and detail card expose the contact details linked to them.

### Floor plan

- Zones and tables with capacity, active state, shape and position.
- Interactive plan editor with drag-and-drop, zoom, occupancy states and
  save/undo.
- Server-side validation keeps every table inside the plan canvas.

### Staff and roles

- `OWNER` / `MANAGER` / `HOST` roles enforced on every admin page and API route.
- Staff creation, role changes, activation and password changes.
- The last active `OWNER` cannot be demoted or deactivated.
- Passwords are hashed with bcrypt (cost 12).

### Analytics

- Booking totals, status breakdown, average party size and no-show rate.
- Daily dynamics, weekday and hour distribution.
- 7/30/90-day presets or a custom range up to 366 days, bucketed in the
  restaurant's timezone.

### Demo mode

- A single `MANAGER` account with `isDemo = true` and server-enforced
  read-only access.
- Settings and staff routes deny both reads and writes; other admin routes deny
  writes with `403 DEMO_READ_ONLY`.
- Fail-closed database/schema guards, a canonical seed and a guarded
  `npm run demo:reset` command.
- Daily restoration through GitHub Actions.

### Operations

- `GET /api/health` reports PostgreSQL availability for liveness/readiness
  probes.
- Idempotent seed that creates demo data and, outside Demo Mode, the first
  `OWNER`.
- CI pipeline with typecheck, lint, tests and a production build against
  PostgreSQL.

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16.4 (Pages Router) |
| UI | React 19.3, Tailwind CSS 4.3 |
| Language | TypeScript 5.9 (`strict`) |
| Data | PostgreSQL 14+ (PostgreSQL 17 on Prisma Postgres), Prisma 7.10 with `@prisma/adapter-pg` |
| Server state | TanStack Query 5.105, Axios 1.21 |
| Forms and validation | React Hook Form 7.91, Zod 4.6 |
| Auth and sessions | `iron-session` encrypted httpOnly cookie, `bcryptjs` |
| Time and phone | `@js-temporal/polyfill`, `libphonenumber-js` |
| Charts | Recharts 3.10 |
| Testing and lint | Vitest 5, React Testing Library, ESLint 9 |
| Deployment and CI | Vercel, GitHub Actions, Prisma migrations |

## Architecture and technical decisions

- **Rendering.** `/` and every `/admin/*` page are server-rendered with
  `getServerSideProps`; admin data is then fetched in the browser through
  TanStack Query. The initial access check happens on the server, not in the
  client bundle.
- **Layers.** `src/pages/api/*` routes validate the request and call services;
  business logic lives in `src/server/services/*`, client HTTP functions in
  `src/services/*`, Zod schemas in `src/schemas/*`. Prisma is never imported
  into client code.
- **Data model.** `Restaurant`, `Zone`, `Table`, `Customer`, `Reservation`,
  `StaffUser`. Visit times are stored in UTC (`startsAt`, `endsAt`); slot
  generation, day boundaries and analytics are computed in
  `Restaurant.timezone` with `@js-temporal/polyfill`.
- **Booking concurrency.** Availability and table assignment run in a
  `Serializable` transaction. Serialization/deadlock failures are retried up to
  three times, so two simultaneous requests cannot reserve the same table.
  `PENDING` reservations carry a hold deadline and stop blocking the table once
  it expires.
- **Auth.** Passwords are hashed with bcrypt. The session is an encrypted
  httpOnly cookie that stores only the staff id; role and activity are re-read
  from the database on every request. Admin API routes go through one
  `withAdminApiAuth` guard that checks the session, same-origin requests for
  mutations, role permissions and Demo Mode.
- **Validation and errors.** Every API response uses one envelope:
  `{ success, data }` or `{ success, error: { code, message, details? } }`.
  Internal errors are logged without secrets and returned as `INTERNAL_ERROR`.
- **Migrations.** The eight Prisma migrations in `prisma/migrations/` are the
  source of truth for the schema. `npm run db:deploy` applies existing
  migrations in production; `npm run db:generate` regenerates the Prisma Client
  after a schema change.
- **Environment isolation.** Production uses `DATABASE_URL` and
  `DATABASE_URL_POOLED`. Vercel Preview uses only `PREVIEW_DATABASE_URL` and
  `PREVIEW_DATABASE_URL_POOLED` and fails closed if either is missing. The Demo
  is a separate Vercel project pointing at its own `tablehouse_demo` schema in
  the Preview database; `DEMO_DATABASE_NAME` and `DEMO_DATABASE_SCHEMA` are
  checked against both direct and pooled URLs before any request, seed or reset.
- **Demo read-only model.** The `isDemo` flag is read from the database on every
  request. `withAdminApiAuth` applies the demo policy before the role check:
  mutating methods are rejected for every admin route, while settings and staff
  use `demo: "deny"` to block reads as well. A misconfigured role cannot turn
  the demo account into a regular employee.
- **Demo reset.** `scripts/demo-reset.ts` checks the demo mode, database name,
  schema and contents, refuses to clear a database with non-demo staff, and
  delegates the actual restore to the canonical seed. The GitHub Actions
  workflow runs the dry-run first, then the reset, using the `demo` Environment
  secrets.

## Getting started

### Prerequisites

- Node.js 22.12 or newer (enforced by `engines` in `package.json`).
- npm — the lockfile is committed, so install with `npm ci`.
- PostgreSQL 14 or newer. Integration tests need a separate `tablehouse_test`
  database.

### 1. Clone and install

```bash
git clone https://github.com/Dendru/restaurant-management-platform.git
cd restaurant-management-platform
npm ci
```

### 2. Create the databases

```bash
createdb tablehouse
createdb tablehouse_test
```

The connection strings must point to those databases:

```text
postgresql://postgres:postgres@localhost:5432/tablehouse?schema=public
postgresql://postgres:postgres@localhost:5432/tablehouse_test?schema=public
```

### 3. Configure the environment

```bash
cp .env.example .env
```

On Windows: `copy .env.example .env`. Then set:

- `DATABASE_URL` — the local `tablehouse` database.
- `SESSION_SECRET` — at least 32 characters.
- `SEED_STAFF_PASSWORD` — 16–128 characters for the first `OWNER`.
- `TEST_DATABASE_URL` — optional; enables the integration tests.

Generate a session secret with:

```bash
node --input-type=module -e "import { randomBytes } from 'node:crypto'; process.stdout.write(randomBytes(32).toString('base64url'))"
```

`.env` is ignored by git. Never commit real passwords, session secrets or
connection strings.

### 4. Prepare the database and start

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

- Application: <http://localhost:3000>
- Admin panel: <http://localhost:3000/admin/login>
- Seeded owner: `manager@tablehouse.test` with the password from
  `SEED_STAFF_PASSWORD`

`db:generate` must be run after every change to `prisma/schema.prisma`: Prisma 7
does not generate the client during migration. Production uses `db:deploy`.

### Useful scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` | Generate Prisma Client and run the production build. |
| `npm run start` | Start the production server (`PORT`, default `3000`). |
| `npm run lint` | ESLint. |
| `npm run typecheck` | TypeScript without emitting files. |
| `npm test` | Run the Vitest suite once. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run db:generate` | Generate Prisma Client into `src/generated/prisma`. |
| `npm run db:migrate` | Apply migrations in development and create new ones. |
| `npm run db:deploy` | Apply existing migrations in production. |
| `npm run db:seed` | Idempotent seed: demo data and, outside Demo Mode, the first `OWNER`. |
| `npm run demo:reset` | Restore the demo database. |
| `npm run demo:reset:dry` | Print the demo reset plan without deleting or seeding. |
| `npm run db:test:deploy` | Apply migrations to `tablehouse_test`. |
| `npm run db:test:status` | Show migration status of `tablehouse_test`. |

## Environment variables

Copy `.env.example` to `.env` and fill in the values. The table below lists the
variables the application actually reads.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Direct PostgreSQL URL for Production, local development and CI: Prisma CLI, migrations, seed, demo reset and the app fallback. Add `sslmode` for managed PostgreSQL. |
| `DATABASE_URL_POOLED` | no | Pooled URL for Production and local application traffic; falls back to `DATABASE_URL` when empty. |
| `PREVIEW_DATABASE_URL` | for Preview | Direct URL of the Preview database. Required when `VERCEL_ENV=preview`; never falls back to `DATABASE_URL`. |
| `PREVIEW_DATABASE_URL_POOLED` | for Preview | Pooled URL of the Preview database. Required when `VERCEL_ENV=preview`; never falls back to `DATABASE_URL_POOLED`. |
| `SESSION_SECRET` | yes | Session cookie encryption key, at least 32 characters. The placeholder from `.env.example` is rejected in production. |
| `TEST_DATABASE_URL` | for tests | Separate `tablehouse_test` database; without it integration tests are skipped. |
| `SEED_STAFF_EMAIL` | no | Email of the first staff member; defaults to `manager@tablehouse.test`. |
| `SEED_STAFF_PASSWORD` | for seed | Password of the created `OWNER` when seeding a normal database (16–128 characters). Not needed in Demo Mode. |
| `SEED_RESTAURANT_NAME` | no | Name of the restaurant created by the seed. |
| `SEED_DEMO_DATA` | no | `true`/`false`: demo zones, tables, customers and reservations. Defaults to `true` outside production. |
| `SEED_ALLOW_DEMO_IN_PRODUCTION` | no | Extra safety switch that allows the demo seed when `NODE_ENV=production`. |
| `SEED_BASE_DATE` | no | `YYYY-MM-DD` anchor for generated demo data. |
| `SEED_DEMO_HOLD_MINUTES` | no | Lifetime of seeded `PENDING` demo bookings in minutes; defaults to `10`. The public demo uses `1440`. |
| `PENDING_HOLD_MINUTES` | no | Lifetime of `PENDING` bookings created by the public form; defaults to `10`. The public demo uses `120`. |
| `DEMO_MODE_ENABLED` | no | `true` enables the public read-only demo account. Disabled by default. |
| `DEMO_DATABASE_NAME` | for demo | Demo database name; must exactly match the database in the direct URL. |
| `DEMO_DATABASE_SCHEMA` | no | Optional schema guard for a demo isolated in its own schema (for example `tablehouse_demo`). When set, both direct and pooled URLs must select exactly that schema. |
| `DEMO_STAFF_EMAIL` | no | Demo account email; defaults to `demo@tablehouse.test`. |
| `DEMO_STAFF_PASSWORD` | for demo | Password of the demo `MANAGER` (16–128 characters); used by the one-click demo login and required by the demo seed and reset. It is server-only and never sent to the browser. |
| `TRUSTED_PROXY_HOPS` | no | Number of trusted reverse proxies in front of the app; defaults to `0`. |

Required variables are validated centrally in `src/lib/env.ts` at server start
(`src/instrumentation.ts`) and when the Prisma Client is created. The required
set depends on the deployment: Production and local development use
`DATABASE_URL`, while `VERCEL_ENV=preview` requires both
`PREVIEW_DATABASE_URL` and `PREVIEW_DATABASE_URL_POOLED`. Error messages contain
only variable names and format requirements; values and secrets never reach the
logs.

## Deploying to Vercel with Prisma Postgres

Tablehouse selects the database by `VERCEL_ENV`. Production uses
`DATABASE_URL` and `DATABASE_URL_POOLED`; Preview uses
`PREVIEW_DATABASE_URL` and `PREVIEW_DATABASE_URL_POOLED` and fails closed if
either is missing, without falling back to Production. Locally and in CI the
existing `DATABASE_URL` / `DATABASE_URL_POOLED` scheme is unchanged. Enable
System Environment Variables in the Vercel project so `VERCEL_ENV` is
available.

The running application uses the pooled URL; Prisma CLI, migrations, the seed
and the demo reset use the direct URL of the same environment. `npm run build`
runs `prisma generate && next build` and never connects to the database, applies
migrations or seeds data. Run those steps manually with the direct URL, keep a
separate database in the Preview scope, and use a separate project for Demo
Mode — either a dedicated demo database or the Preview database with a dedicated
`schema` (for example `tablehouse_demo`). See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Testing

```bash
npm run typecheck
npm run lint
npm test
```

- Unit and API tests run without a database.
- Integration tests are enabled when `TEST_DATABASE_URL` is set; Vitest swaps
  `DATABASE_URL` for the test database and clears `DATABASE_URL_POOLED`,
  `PREVIEW_DATABASE_URL`, `PREVIEW_DATABASE_URL_POOLED` and `VERCEL_ENV`, so
  working data is never touched and pulled Vercel variables cannot redirect
  tests to a cloud database.
- Prepare the test database with `npm run db:test:deploy` and inspect it with
  `npm run db:test:status`. Both commands reject a URL that does not point
  exactly to `tablehouse_test`.

## Documentation

- [docs/API.md](docs/API.md) — endpoints, healthcheck, staff login and analytics.
- [docs/SECURITY.md](docs/SECURITY.md) — security headers, sessions, roles and
  rate limiting.
- [docs/DEMO.md](docs/DEMO.md) — public demo mode, read-only policy and reset.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — CI, seed, demo and production
  deployment, known limitations.

The detailed operational documentation is currently written in Russian.

## Limitations

This is a portfolio project, not a commercial SaaS product. It is deliberately
single-tenant: services always work with the first restaurant by `createdAt`.

- Rate limiting is stored in process memory; multiple instances need shared
  storage such as Redis.
- Sessions are stateless and cannot be revoked before the cookie expires
  (8 hours).
- The CSP allows inline scripts and `'unsafe-eval'`, which Next.js requires; a
  nonce-based policy is not implemented.
- There is no booking idempotency key, so a client that retries a timed-out
  request could create a second reservation.
- No email or SMS notifications, no staff password recovery and no payment or
  financial reporting.
- The Demo is read-only and its data is reset daily; Production and the Demo are
  separate deployments with separate databases.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#ограничения) for the full list.
