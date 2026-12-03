# Tablehouse — Restaurant Management Platform

A full-stack reservation platform for restaurants: a public booking flow for
guests and a staff admin panel for reservations, floor plan management and
occupancy analytics.

Portfolio project built with Next.js (Pages Router), React, TypeScript,
PostgreSQL and Prisma. The focus is production behaviour: server-side
authorization on every page and admin route, timezone-correct scheduling,
concurrency-safe booking and a reproducible local setup.

## Live demo

**[tablehouse-demo.vercel.app](https://tablehouse-demo.vercel.app)** — a public
instance running on seeded demo data, deployed as a separate Vercel project.

The demo is isolated from Production: it connects to its own `tablehouse_demo`
schema inside the Preview database and fails closed if the direct or pooled URL
selects a different schema, so it can never read or write the Production
database. The demo manager account is read-only — it can browse reservations,
the floor plan and analytics, while every mutation and the settings and staff
sections are rejected with `403 DEMO_READ_ONLY`. A scheduled GitHub Actions
workflow restores the canonical seed, so the data can be changed freely. Demo
staff credentials are shared privately and are not stored in this repository.

## Screenshots

All screenshots are taken from the running application with its seeded demo
data. The interface is currently in Russian.

**Public booking flow** — availability for the selected date and party size,
three-step form with server-side validation.

![Public booking flow](docs/screenshots/01-public-booking.png)

**Reservations** — status and date filters, guest contacts, assigned table and
status actions.

![Admin reservations](docs/screenshots/02-admin-reservations.png)

**Floor plan editor** — drag-and-drop table layout per zone, with occupancy
states and save/undo.

![Floor plan editor](docs/screenshots/03-floor-plan.png)

**Analytics** — KPIs, daily dynamics, weekday and hour distribution for a
30-day range.

![Analytics dashboard](docs/screenshots/04-analytics.png)

## Features

**Guest booking**

- Availability search by date and party size with local restaurant slots.
- Three-step booking form (time → contact details → review) with validation of
  name, phone and comment.
- Result screen with the confirmation code.

**Reservations**

- Automatic table assignment based on capacity.
- Overlap protection inside a `Serializable` transaction with retries on
  serialization and deadlock errors.
- `PENDING` request with a hold that stops blocking the table once it expires
  (`PENDING_HOLD_MINUTES`, default 10 minutes).
- Status transitions and table reassignment from the admin panel.

**Admin panel**

- Daily overview, reservation list and reservation detail card.
- Zones and tables, interactive drag-and-drop floor plan.
- Restaurant settings, staff management and analytics.
- `OWNER` / `MANAGER` / `HOST` roles enforced server-side on every page and
  every admin API route.

**Analytics**

- KPIs, daily dynamics, weekday and hour distribution, status breakdown.
- 7/30/90-day presets or a custom range up to 366 days, bucketed in the
  restaurant's timezone.

**Demo Mode**

- Optional public demo account (`MANAGER`) with server-enforced read-only
  access to reservations, floor plan and analytics.
- Settings and staff management are denied entirely; forbidden operations
  return `403 DEMO_READ_ONLY`.
- Separate demo database or a dedicated schema inside the existing Preview
  database, fail-closed environment checks, canonical seed and a safe
  `npm run demo:reset` command for daily restoration.

**Operations**

- `GET /api/health` with PostgreSQL status for liveness and readiness probes.
- Idempotent seed that creates a demo restaurant and, outside Demo Mode, the
  first `OWNER`.
- CI pipeline (typecheck, lint, tests, build) against PostgreSQL 14.

## Tech stack

| Layer             | Technology                                              |
| ----------------- | ------------------------------------------------------- |
| Framework         | Next.js 16.4.6 (Pages Router)                           |
| UI                | React 19.3, Tailwind CSS 4.3                            |
| Language          | TypeScript 5.9 (`strict`)                               |
| Data              | PostgreSQL 14+ (PostgreSQL 17 on Prisma Postgres), Prisma 7.10 with `@prisma/adapter-pg` |
| Server state      | TanStack Query 5.105, Axios 1.21                        |
| Forms             | React Hook Form 7.91, Zod 4.6                           |
| Auth              | `iron-session` (encrypted httpOnly cookie), `bcryptjs`  |
| Time and phone    | `@js-temporal/polyfill`, `libphonenumber-js`            |
| Charts            | Recharts 3.10                                           |
| Testing and lint  | Vitest 5, React Testing Library, ESLint 9               |

## Architecture at a glance

- **Rendering.** `/` and every `/admin/*` page are server-rendered with
  `getServerSideProps`; admin data is then fetched in the browser through
  TanStack Query.
- **Layers.** `src/pages/api/*` routes only validate the request and call
  services; business logic lives in `src/server/services/*`, client HTTP
  functions in `src/services/*`, Zod schemas in `src/schemas/*`. Prisma never
  reaches the client bundle.
- **Data.** `Restaurant`, `Zone`, `Table`, `Customer`, `Reservation`,
  `StaffUser`. Timestamps are stored in UTC (`startsAt`, `endsAt`), while slots,
  display and analytics boundaries are computed in `Restaurant.timezone`.
- **Auth.** Passwords are hashed with bcrypt; the session is an encrypted
  httpOnly cookie (`iron-session`) that stores only the staff id. Role and
  activity are re-read from the database on every request.
- **Errors.** Every API response uses one envelope: `{ success, data }` or
  `{ success, error: { code, message, details? } }`. Internal errors are logged
  without secrets and returned as `INTERNAL_ERROR`.

## Getting started

### Prerequisites

- Node.js 22.12 or newer (enforced by `engines` in `package.json`).
- npm — the lockfile is committed, so install with `npm ci`.
- PostgreSQL 14; integration tests need a separate `tablehouse_test` database.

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

On Windows: `copy .env.example .env`. Then set `DATABASE_URL`,
`SESSION_SECRET` (at least 32 characters) and `SEED_STAFF_PASSWORD`
(16–128 characters). Generate a session secret with:

```bash
node --input-type=module -e "import { randomBytes } from 'node:crypto'; process.stdout.write(randomBytes(32).toString('base64url'))"
```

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

## Environment variables

Copy `.env.example` to `.env` and fill in the values. `.env` is ignored by git.

| Variable                        | Required  | Purpose                                                                                                        |
| ------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | yes       | Direct PostgreSQL URL for Production, local development and CI: Prisma CLI, migrations, seed, demo reset and the app fallback. Add `sslmode` for managed PostgreSQL. |
| `DATABASE_URL_POOLED`           | no        | Pooled URL for Production and local application traffic; falls back to `DATABASE_URL` when empty. The Vercel Prisma Postgres integration may provide it automatically; if missing, add it from Prisma Console. |
| `PREVIEW_DATABASE_URL`          | for Preview | Direct URL of the Preview database. Required when `VERCEL_ENV=preview`; never falls back to `DATABASE_URL`. |
| `PREVIEW_DATABASE_URL_POOLED`   | for Preview | Pooled URL of the Preview database. Required when `VERCEL_ENV=preview`; never falls back to `DATABASE_URL_POOLED`. |
| `SESSION_SECRET`                | yes       | Session cookie encryption key, at least 32 characters. The placeholder from `.env.example` is rejected in production. |
| `TEST_DATABASE_URL`             | for tests | Separate `tablehouse_test` database; without it integration tests are skipped.                                  |
| `SEED_STAFF_EMAIL`              | no        | Email of the first staff member; defaults to `manager@tablehouse.test`, set a real one for production.          |
| `SEED_STAFF_PASSWORD`           | for seed  | Password of the created `OWNER` when seeding a normal database (16–128 characters). Not needed in Demo Mode, which creates only a demo `MANAGER`. Never stored in the repository. |
| `SEED_RESTAURANT_NAME`          | no        | Name of the restaurant created by the seed.                                                                     |
| `SEED_DEMO_DATA`                | no        | `true`/`false`: demo zones, tables, customers and reservations. Defaults to `true` outside production.          |
| `SEED_ALLOW_DEMO_IN_PRODUCTION` | no        | Extra safety switch that allows the demo seed when `NODE_ENV=production`.                                       |
| `SEED_BASE_DATE`                | no        | `YYYY-MM-DD` date used as the base for generated demo data.                                                     |
| `SEED_DEMO_HOLD_MINUTES`        | no        | Lifetime of seeded `PENDING` demo bookings in minutes; defaults to `10`. Use `1440` for the public demo.        |
| `PENDING_HOLD_MINUTES`          | no        | Lifetime of `PENDING` bookings created by the public form; defaults to `10`. Raise it for a read-only demo (`120`). |
| `DEMO_MODE_ENABLED`             | no        | `true` enables the public read-only demo account. Disabled by default.                                          |
| `DEMO_DATABASE_NAME`            | for demo  | Demo database name; must exactly match the database in `DATABASE_URL` (the direct URL).                        |
| `DEMO_DATABASE_SCHEMA`          | no        | Optional schema guard for a demo isolated in its own schema (for example `tablehouse_demo` in the Preview database). When set, both the direct and pooled URLs must select exactly that schema. |
| `DEMO_STAFF_EMAIL`              | no        | Demo account email; defaults to `demo@tablehouse.test`.                                                          |
| `DEMO_STAFF_PASSWORD`           | for demo  | Password of the demo `MANAGER` (16–128 characters); required by the demo seed and reset.                        |
| `TRUSTED_PROXY_HOPS`            | no        | Number of trusted reverse proxies in front of the app; defaults to `0`.                                          |

Required variables are validated centrally in `src/lib/env.ts` at server start
(`src/instrumentation.ts`) and when the Prisma Client is created. The required
set depends on the deployment: Production and local development use
`DATABASE_URL`, while `VERCEL_ENV=preview` requires both `PREVIEW_DATABASE_URL`
and `PREVIEW_DATABASE_URL_POOLED`. Error messages contain only variable names
and format requirements — values and secrets never reach the logs.

## Scripts

| Script                 | Description                                              |
| ---------------------- | -------------------------------------------------------- |
| `npm run dev`          | Start the development server.                             |
| `npm run build`        | Generate Prisma Client and run the production build.      |
| `npm run start`        | Start the production server (`PORT`, default `3000`).     |
| `npm run lint`         | ESLint.                                                   |
| `npm run typecheck`    | TypeScript without emitting files.                        |
| `npm test`             | Run the Vitest suite once.                                |
| `npm run test:watch`   | Run Vitest in watch mode.                                 |
| `npm run db:generate`  | Generate Prisma Client into `src/generated/prisma`.       |
| `npm run db:migrate`   | Apply migrations in development and create new ones.      |
| `npm run db:deploy`    | Apply existing migrations in production.                  |
| `npm run db:seed`      | Idempotent seed: demo data and, outside Demo Mode, the first `OWNER`. |
| `npm run demo:reset`   | Restore the demo database.                               |
| `npm run demo:reset:dry` | Print the demo reset plan without deleting or seeding. |
| `npm run db:test:deploy` | Apply migrations to `tablehouse_test`.                  |
| `npm run db:test:status` | Show migration status of `tablehouse_test`.             |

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

- Rate limiting is stored in process memory; multiple instances need shared
  storage such as Redis.
- Sessions are stateless and cannot be revoked before the cookie expires
  (8 hours).
- The CSP allows inline scripts and `'unsafe-eval'`, which Next.js requires; a
  nonce-based policy is not implemented.
- The application is single-tenant: services always work with the first
  restaurant by `createdAt`.
- No email or SMS notifications and no staff password recovery.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#ограничения) for the full list.
