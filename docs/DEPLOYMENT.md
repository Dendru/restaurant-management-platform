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
  3 зоны, 18 столов, 12 гостей и 24 брони на ±12 дней вокруг сегодняшней даты.
- **Первый сотрудник** создаётся как `OWNER`. Задайте `SEED_STAFF_PASSWORD`
  (16–128 символов) перед первым запуском; email по умолчанию
  `manager@tablehouse.test`, для production задайте `SEED_STAFF_EMAIL`.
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

Публичное демо — отдельная база `tablehouse_demo` и отдельный процесс
приложения. Не включайте Demo Mode на рабочей базе: seed и reset откажутся
работать при несовпадении имени, но лучшая защита — физически разные базы.

1. Создайте базу и примените миграции:

   ```bash
   createdb tablehouse_demo
   DATABASE_URL=postgresql://.../tablehouse_demo npm run db:deploy
   ```

2. Задайте окружение демо-процесса:

   ```text
   DATABASE_URL=postgresql://.../tablehouse_demo
   DEMO_MODE_ENABLED=true
   DEMO_DATABASE_NAME=tablehouse_demo
   DEMO_STAFF_EMAIL=demo@tablehouse.test
   DEMO_STAFF_PASSWORD=<16-128 символов>
   SEED_DEMO_HOLD_MINUTES=1440
   ```

   `DATABASE_URL` должен указывать именно на `tablehouse_demo`; иначе вход в
   демо, seed и reset будут закрыты.

3. Наполните базу:

   ```bash
   npm run db:seed
   ```

   Seed создаст только демо-`MANAGER` и синтетические данные. `OWNER` в
   демо-базе не создаётся.

4. Проверьте reset без изменений и настройте ежедневный запуск:

   ```bash
   npm run demo:reset -- --dry-run
   npm run demo:reset
   ```

   Пример cron для 03:00 Europe/Moscow:

   ```cron
   0 3 * * * cd /srv/tablehouse-demo && /usr/bin/npm run demo:reset >> /var/log/tablehouse-demo-reset.log 2>&1
   ```

   Reset удаляет все брони, гостей, столы, зоны и демо-аккаунт, затем запускает
   seed заново. Команда откажется работать, если в базе есть обычные
   сотрудники, поэтому случайно очистить рабочую базу нельзя.

5. После развёртывания проверьте прямые API-запросы: чтение броней — `200`,
   изменение брони — `403 DEMO_READ_ONLY`, настройки и сотрудники — `403
   DEMO_READ_ONLY`. Публичные учётные данные добавьте в README только после
   успешной проверки.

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
   `SESSION_SECRET` длиной не менее 32 символов и `TRUSTED_PROXY_HOPS` по числу
   реальных прокси. Production-сервер откажется стартовать с placeholder-секретом
   из `.env.example`.
2. **Миграции.** `npm run db:deploy` (`prisma migrate deploy`) выполняйте один
   раз на релиз, до запуска новых инстансов и до `db:seed`. Не используйте
   `db:migrate` (`migrate dev`) в production: он предназначен для разработки.
   Перед миграцией сделайте резервную копию БД.
3. **Сборка.** `npm run db:generate` обязателен до `npm run build` на чистом
   окружении: Prisma Client генерируется в `src/generated/prisma`.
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

## Ограничения

- Rate limit хранится в памяти процесса; для нескольких инстансов нужно общее
  хранилище (например, Redis). При `TRUSTED_PROXY_HOPS=0` учитывается адрес
  прокси, поэтому за reverse proxy переменную нужно настроить.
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
- Нет Dockerfile и конфигурации конкретного хостинга; production-развёртывание
  выполняется на Node.js-сервере по инструкции выше.
- Демонстрационные брони `TH-DEMO-*` обновляются при каждом seed. Не запускайте
  demo-seed и `npm run demo:reset` на базе с реальными данными. Reset дополнительно
  отказывается работать при наличии обычных сотрудников.
