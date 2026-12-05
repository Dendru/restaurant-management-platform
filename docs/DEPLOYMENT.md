# Развёртывание и эксплуатация

## CI (GitHub Actions)

Workflow `.github/workflows/ci.yml` запускается на push в `main` и на pull request:

1. `npm ci`;
2. создание базы `tablehouse_test` в сервисном PostgreSQL 14;
3. `npm run db:generate`;
4. `npm run db:deploy` и `npm run db:test:deploy`;
5. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

CI использует только одноразовые учётные данные сервисного контейнера
(`tablehouse`/`tablehouse`) и тестовый `SESSION_SECRET`; реальные секреты не нужны.
Проверить локально можно теми же командами, предварительно задав
`DATABASE_URL`, `TEST_DATABASE_URL` и `SESSION_SECRET`.

## Seed и первый OWNER

`npm run db:seed` идемпотентен: он создаёт недостающие записи и не удаляет
данные. Повторный запуск обновляет только демонстрационные брони с кодами
`TH-DEMO-*`, чтобы их даты оставались актуальными.

- **Локально** demo-данные включены по умолчанию: ресторан `Tablehouse Demo`,
  3 зоны, 18 столов, 12 гостей и 27 броней (24 на ±12 дней и 3 на сегодня).
- **Первый сотрудник** создаётся как `OWNER` только при обычном seed. Задайте
  `SEED_STAFF_PASSWORD` (16–128 символов) перед первым запуском; email по
  умолчанию `manager@tablehouse.test`, для production задайте
  `SEED_STAFF_EMAIL`.
- **Demo Mode** (`DEMO_MODE_ENABLED=true`) создаёт единственного
  демонстрационного `MANAGER` с `isDemo=true` и никогда не создаёт `OWNER`.
  Для него нужен `DEMO_STAFF_PASSWORD`, а не `SEED_STAFF_PASSWORD`.
- **Production**: при `NODE_ENV=production` demo-данные по умолчанию выключены.
  Чтобы создать рабочий ресторан и владельца, выполните seed с
  `SEED_DEMO_DATA=false`, `SEED_STAFF_EMAIL` и `SEED_STAFF_PASSWORD`. Для
  намеренной демонстрационной базы demo можно включить явно:
  `SEED_DEMO_DATA=true SEED_ALLOW_DEMO_IN_PRODUCTION=true`.
- Seed не меняет пароль существующего сотрудника, если `SEED_STAFF_PASSWORD`
  не задан, и никогда не делает демонстрационного сотрудника владельцем
  production-базы «незаметно»: первый аккаунт — это явно заданный email.
- Демонстрационные данные не удаляются при выключении demo-режима; для чистой
  production-базы используйте отдельную БД, а не очистку рабочей.

## Demo-развёртывание

Публичное демо — отдельный Vercel-проект. Третья база не обязательна:
безопасно использовать существующую Preview-базу (`tablehouse-preview-db`) с
отдельной schema `tablehouse_demo`. Prisma Postgres называет каждую базу
`postgres`, поэтому schema — реальный разделитель. Отдельная третья база нужна
только если провайдер запрещает дополнительные schema.

### Рекомендованный вариант: Preview-база + schema

1. Создайте schema один раз через SQL Editor Prisma Console или `psql` с direct
   URL Preview-базы:

   ```sql
   CREATE SCHEMA IF NOT EXISTS tablehouse_demo;
   ```

2. Создайте отдельный Vercel-проект `tablehouse-demo`, подключите репозиторий и
   задайте переменные окружения для **Production**:

   ```text
   DATABASE_URL=postgres://...:5432/postgres?schema=tablehouse_demo&sslmode=require
   DATABASE_URL_POOLED=postgres://...pooler...:5432/postgres?schema=tablehouse_demo&sslmode=require
   DEMO_MODE_ENABLED=true
   DEMO_DATABASE_NAME=postgres
   DEMO_DATABASE_SCHEMA=tablehouse_demo
   DEMO_STAFF_EMAIL=demo@tablehouse.test
   DEMO_STAFF_PASSWORD=<16–128 символов>
   SESSION_SECRET=<уникальный, не менее 32 символов>
   SEED_DEMO_HOLD_MINUTES=1440
   PENDING_HOLD_MINUTES=120
   TRUSTED_PROXY_HOPS=<после проверки X-Forwarded-For>
   ```

   - Оба URL обязаны содержать `?schema=tablehouse_demo`. Приложение проверяет
     и direct, и pooled URL, и не стартует при расхождении.
   - Не задавайте `PREVIEW_DATABASE_URL`/`PREVIEW_DATABASE_URL_POOLED` в этом
     проекте: Demo должен разворачиваться как Production
     (`VERCEL_ENV=production`). Preview-деплой этого проекта без Preview-URL
     завершится ошибкой конфигурации — это ожидаемое fail-closed поведение.
   - `SESSION_SECRET` уникален для Demo; не копируйте Production или Preview.
   - Для текущего публичного read-only Demo пароль намеренно опубликован в
     README и хранится в Vercel Demo env и GitHub Environment `demo`. Для любого
     другого демо-развёртывания не публикуйте пароль и передайте его вне
     репозитория.

3. Примените миграции и seed вручную с direct URL (никогда из Build Command):

   **Bash:**

   ```bash
   export DATABASE_URL="postgres://...:5432/postgres?schema=tablehouse_demo&sslmode=require"
   npm ci
   npm run db:generate
   npm run db:deploy

   DEMO_MODE_ENABLED=true \
   DEMO_DATABASE_NAME=postgres \
   DEMO_DATABASE_SCHEMA=tablehouse_demo \
   DEMO_STAFF_PASSWORD="<16–128 символов>" \
   npm run db:seed
   ```

   **Windows PowerShell:**

   ```powershell
   $env:DATABASE_URL = "postgres://...:5432/postgres?schema=tablehouse_demo&sslmode=require"
   npm ci
   npm run db:generate
   npm run db:deploy
   $env:DEMO_MODE_ENABLED = "true"
   $env:DEMO_DATABASE_NAME = "postgres"
   $env:DEMO_DATABASE_SCHEMA = "tablehouse_demo"
   $env:DEMO_STAFF_PASSWORD = "<16–128 символов>"
   npm run db:seed
   ```

   Seed создаст только демо-`MANAGER` и синтетические данные. `OWNER` в
   демо-базе не создаётся.

4. Проверьте reset без изменений и включите восстановление:

   ```bash
   npm run demo:reset:dry
   npm run demo:reset
   ```

   Для Vercel используйте `.github/workflows/demo-reset.yml` (GitHub
   Environment `demo`). Секреты и расписание описаны в [DEMO.md](./DEMO.md).
   Reset удаляет все брони, гостей, столы, зоны и демо-аккаунт, затем запускает
   seed. При наличии обычных сотрудников он откажется работать.

5. После развёртывания проверьте прямые API-запросы: чтение броней — `200`,
   изменение брони — `403 DEMO_READ_ONLY`, настройки и сотрудники — `403
   DEMO_READ_ONLY`. Кнопка **«Войти как демо»** на `/admin/login` должна
   создавать сессию; пароль остаётся только в серверном окружении Demo.

### Если нужна отдельная база

Если провайдер запрещает дополнительные schema, создайте отдельную Prisma
Postgres базу только для Demo и задайте `DEMO_DATABASE_NAME=postgres` без
`DEMO_DATABASE_SCHEMA`. Это единственная ситуация, в которой оправдана третья
база: иначе изоляция недостижима. Порядок миграций и seed тот же.

Подробности и матрица прав — в [DEMO.md](./DEMO.md).

## Развёртывание в production

Приложение — обычный Node.js-сервер Next.js; отдельный Docker-образ в
репозитории не поставляется. Минимальный порядок действий:

```bash
npm ci
npm run db:generate
npm run db:deploy
npm run build
NODE_ENV=production npm run start
```

1. **Переменные окружения.** Задайте `DATABASE_URL` с TLS-параметром вашего
   провайдера (например, `?schema=public&sslmode=require`), уникальный
   `SESSION_SECRET` длиной не менее 32 символов и `TRUSTED_PROXY_HOPS` после
   проверки фактического `X-Forwarded-For` — по числу реальных доверенных
   прокси. Production-сервер откажется стартовать с placeholder-секретом
   из `.env.example`.
2. **Миграции.** `npm run db:deploy` (`prisma migrate deploy`) выполняйте один
   раз на релиз, до запуска новых инстансов и до `db:seed`. Не используйте
   `db:migrate` (`migrate dev`) в production: он предназначен для разработки.
   Перед миграцией сделайте резервную копию БД.
3. **Сборка.** `npm run build` сначала выполняет `prisma generate`, поэтому
   клиент в `src/generated/prisma` создаётся и на чистом окружении. Отдельный
   `npm run db:generate` нужен только если клиент требуется до сборки.
4. **Seed.** Для рабочей базы один раз выполните seed с `SEED_DEMO_DATA=false`,
   `SEED_STAFF_EMAIL` и `SEED_STAFF_PASSWORD`, затем смените пароль через
   админку при необходимости. Demo-данные в production требуют явного
   `SEED_ALLOW_DEMO_IN_PRODUCTION=true` и предназначены только для staging.
5. **Запуск.** `npm run start` слушает `PORT` (по умолчанию 3000).
   Healthcheck — `GET /api/health`: `200` при доступной БД, `503` при
   недоступной; настройте liveness/readiness на этот маршрут.
6. **HTTPS и reverse proxy.** Production-cookie имеют флаг `Secure`, HSTS
   включается автоматически, а CSRF-проверка принимает только `https` Origin.
   Поэтому TLS должен терминироваться на прокси, а прокси обязан передавать
   исходные `Host`, `Origin`/`Referer` и `X-Forwarded-For`. Не переписывайте
   `Host` на внутренний адрес: same-origin проверка отклонит запросы.
7. **Пул соединений.** Один процесс приложения держит до 10 соединений
   PostgreSQL. При горизонтальном масштабировании учитывайте лимит провайдера;
   для многих инстансов нужен внешний pooler (PgBouncer и т.п.).
8. **Откат.** Миграции применяются вперёд; автоматического rollback нет.
   Откат приложения возможен на предыдущий артефакт, но схему БД нужно
   продумывать отдельно.

Проверить конфигурацию без запуска приложения можно командами
`npm run typecheck`, `npm run lint`, `npm test`, `npm run build` и
`npm run db:deploy` на тестовой базе.

## Vercel + Prisma Postgres

Tablehouse использует отдельные базы для Production и Preview и выбирает
переменные по `VERCEL_ENV`:

| Окружение | Runtime (pooled) | Direct (CLI, миграции, seed, reset) |
| --------- | ---------------- | ---------------------------------- |
| Production (`VERCEL_ENV=production`) | `DATABASE_URL_POOLED`, fallback на `DATABASE_URL` | `DATABASE_URL` |
| Preview (`VERCEL_ENV=preview`) | `PREVIEW_DATABASE_URL_POOLED`, без fallback | `PREVIEW_DATABASE_URL` |
| Локально / CI (`VERCEL_ENV` не задан) | `DATABASE_URL_POOLED`, fallback на `DATABASE_URL` | `DATABASE_URL` |

`VERCEL_ENV` — системная переменная Vercel. В настройках проекта должен быть
включён доступ к system environment variables; иначе приложение не сможет
отличить Preview от локального запуска. Если `VERCEL=1`, а `VERCEL_ENV`
отсутствует или содержит неизвестное значение, приложение и Prisma CLI
завершаются с ошибкой, а не выбирают базу по умолчанию.

Preview не откатывается на `DATABASE_URL` или `DATABASE_URL_POOLED` ни при
каких обстоятельствах: при отсутствии любой из двух Preview-переменных
приложение не стартует, а CLI/seed/reset завершаются с понятной ошибкой.

`POSTGRES_URL`, `PRISMA_DATABASE_URL` и их PREVIEW-аналоги приложением не
читаются. Не полагайтесь на то, что они содержат direct-URL или вообще
присутствуют.

Pooled-URL Prisma Postgres может не содержать имени базы
(`...:5432/?sslmode=require`) — это допустимо; direct-URL по-прежнему обязан
содержать имя базы.

В Production отсутствие `DATABASE_URL_POOLED` означает direct-соединения,
поэтому pooled-URL лучше добавить и проверить до запуска нагрузки.

**Сборка.** Build Command — `npm run build`, то есть
`prisma generate && next build`. `prisma generate` использует direct-URL
текущего окружения: `DATABASE_URL` в Production/локально и
`PREVIEW_DATABASE_URL` в Preview. Сборка не подключается к базе, не применяет
миграции и не запускает seed/reset. `postinstall` намеренно не используется:
`prisma.config.ts` читает URL сразу, а локальный `npm ci` выполняется до
настройки `.env`.

**Ручные шаги после подключения БД:**

Для миграций и seed используется direct-URL. Замените placeholder-значения
на реальные; не коммитьте пароли и connection strings.

Для Production и локальной базы:

**Bash:**

```bash
export DATABASE_URL="postgres://...@db.prisma.io:5432/postgres?sslmode=require"
npm run db:deploy

SEED_DEMO_DATA=false \
SEED_STAFF_EMAIL="owner@example.com" \
SEED_STAFF_PASSWORD="<16-128 символов>" \
npm run db:seed
```

**Windows PowerShell:**

```powershell
$env:DATABASE_URL = "postgres://...@db.prisma.io:5432/postgres?sslmode=require"
npm run db:deploy

$env:SEED_DEMO_DATA = "false"
$env:SEED_STAFF_EMAIL = "owner@example.com"
$env:SEED_STAFF_PASSWORD = "<16-128 символов>"
npm run db:seed
```

Для Preview-базы с локальной машины задайте `DATABASE_URL` явно: в обычном
shell нет `VERCEL_ENV`, поэтому Prisma CLI считает запуск локальным. Не
копируйте сюда production-URL.

**Bash:**

```bash
export DATABASE_URL="<preview direct URL из Prisma Console>"
npm run db:deploy
```

**Windows PowerShell:**

```powershell
$env:DATABASE_URL = "<preview direct URL из Prisma Console>"
npm run db:deploy
```

`vercel env run -e preview` не гарантирует наличие `VERCEL_ENV`, поэтому для
ручных операций задавайте direct-URL явно. Миграции, seed и reset запускайте
вручную или из CI, никогда из Build Command.

**Окружения.** Для Preview подключите отдельную базу, а не Production, иначе
preview-деплой будет читать и писать production-данные. В Preview scope должны
быть только `PREVIEW_DATABASE_URL` и `PREVIEW_DATABASE_URL_POOLED`; не
добавляйте туда production-переменные `DATABASE_URL`/`DATABASE_URL_POOLED`.
Branch-specific значения тоже должны указывать на preview-базу. Для Demo Mode
нужен отдельный Vercel-проект: имя `postgres` в Prisma Postgres не различает
инсталляции, поэтому одного `DEMO_DATABASE_NAME` недостаточно. Используйте
отдельную schema в Preview-базе (`DEMO_DATABASE_SCHEMA=tablehouse_demo`) или
отдельную демо-базу. Подробнее — в [DEMO.md](./DEMO.md) и разделе
«Demo-развёртывание» выше.

**Обязательные переменные.** Задайте отдельный уникальный `SESSION_SECRET`
(≥32 символа) для Production и Preview. `TRUSTED_PROXY_HOPS` задайте только
после проверки фактического `X-Forwarded-For` на Vercel. Значение должно
соответствовать числу доверенных прокси в конкретной инфраструктуре; не
используйте `1` как обязательное значение по умолчанию. `TEST_DATABASE_URL`
в Vercel не задавайте.

## Ограничения

- Rate limit хранится в памяти процесса; для нескольких инстансов нужно общее
  хранилище (например, Redis). При неверном `TRUSTED_PROXY_HOPS` лимиты могут
  считаться по адресу прокси или не применяться вообще (fail-open), поэтому
  значение проверяется по фактическому `X-Forwarded-For`.
- Сессии не отзываются централизованно до истечения cookie; деактивация
  сотрудника действует сразу только потому, что роль и активность читаются из
  БД на каждом запросе.
- Строгая CSP с nonce/hash не настроена; текущая политика сознательно разрешает
  inline-скрипты и стили, необходимые Next.js. `'unsafe-eval'` остаётся в
  production-политике.
- Мультитенантность не реализована: сервисы работают с одним рестораном
  (первым по `createdAt`). Отдельного выбора ресторана в интерфейсе нет.
- Аналитика загружает брони выбранного периода в память процесса для
  бакетирования по локальному времени. Для больших объёмов понадобится
  SQL-агрегация.
- Нет email/SMS-уведомлений гостю и восстановления пароля сотрудника.
- Нет Dockerfile; production-развёртывание описано для Node.js-сервера и
  Vercel + Prisma Postgres (см. раздел выше).
- Демонстрационные брони `TH-DEMO-*` обновляются при каждом seed. Не запускайте
  demo-seed и `npm run demo:reset` на базе с реальными данными. Reset дополнительно
  отказывается работать при наличии обычных сотрудников.
