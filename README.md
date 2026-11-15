# Tablehouse — Restaurant Management Platform

Учебное SaaS-приложение для управления ресторанными бронированиями: публичный приём броней, схема зала, столы, зоны и аналитика загрузки.

Подробные архитектурные решения и статус этапов — в [PROJECT_NOTES.md](./PROJECT_NOTES.md).

## Стек

- Next.js 16.4.3 (Pages Router), React 19.3.0, TypeScript 5.9.3
- Tailwind CSS 4.3.3 с `@tailwindcss/turbopack`
- Prisma 7.10.1, `@prisma/adapter-pg` и PostgreSQL 14; модели, миграции и повторяемый seed
- Axios 1.21.0, TanStack Query 5.105.0, React Hook Form 7.91.0, Zod 4.6.7 и `@hookform/resolvers` 7.0.1
- `@js-temporal/polyfill` для вычислений в часовом поясе ресторана и `libphonenumber-js` для нормализации телефонов
- Recharts 3.10.1
- Vitest 5.0.5, React Testing Library, ESLint 9.39.5

## Требования

- Node.js 22.12.0 или новее (проверяется полем `engines` в `package.json`)
- npm (репозиторий содержит `package-lock.json`, установка — через `npm ci` или `npm install`)
- PostgreSQL 14; для интеграционных тестов нужна отдельная база `tablehouse_test`

## Переменные окружения

Скопируйте `.env.example` в `.env` и заполните значения. `.env` не коммитится.

| Переменная            | Обязательна | Назначение                                                                 |
| --------------------- | ----------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`        | да          | Строка подключения PostgreSQL для приложения, Prisma и seed.                |
| `SESSION_SECRET`      | да          | Ключ шифрования cookie сессии сотрудника, минимум 32 символа.              |
| `TEST_DATABASE_URL`   | для тестов  | Отдельная база `tablehouse_test`; без неё интеграционные тесты пропускаются. |
| `SEED_STAFF_PASSWORD` | нет         | Пароль seed-пользователя `manager@tablehouse.test` (16–128 символов).       |
| `SEED_BASE_DATE`      | нет         | Дата `YYYY-MM-DD`, относительно которой генерируются данные seed.          |
| `TRUSTED_PROXY_HOPS`  | нет         | Количество доверенных reverse proxy перед приложением; по умолчанию `0`.    |

Обязательные переменные проверяются централизованно в `src/lib/env.ts` при старте сервера (`src/instrumentation.ts`) и при создании Prisma Client. Сообщения об ошибках содержат только имена переменных и требования к формату — значения и секреты в логи не попадают.

Сгенерировать `SESSION_SECRET`:

```bash
node --input-type=module -e "import { randomBytes } from 'node:crypto'; process.stdout.write(randomBytes(32).toString('base64url'))"
```

## Настройка PostgreSQL

Создайте основную и тестовую базы (имена можно изменить, но `TEST_DATABASE_URL` обязан указывать именно на базу `tablehouse_test`):

```bash
createdb tablehouse
createdb tablehouse_test
```

`DATABASE_URL` и `TEST_DATABASE_URL` должны иметь вид:

```text
postgresql://postgres:postgres@localhost:5432/tablehouse?schema=public
postgresql://postgres:postgres@localhost:5432/tablehouse_test?schema=public
```

## Установка и запуск

```bash
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Приложение: [http://localhost:3000](http://localhost:3000).

`db:migrate` применяет локальные миграции и создаёт новую при изменении схемы.
После изменения `prisma/schema.prisma` отдельно выполните `npm run db:generate`:
Prisma 7 не генерирует клиент автоматически при миграции. Для production
используется `npm run db:deploy`.

Seed можно запускать повторно, существующие записи не обновляются. Тестовый
сотрудник — `manager@tablehouse.test`; пароль хранится в БД только как
bcrypt-хеш и задаётся через `SEED_STAFF_PASSWORD`. Если переменная не задана,
пароль существующего пользователя не меняется.

## Тестирование

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

- Unit- и API-тесты работают без базы данных.
- Интеграционные тесты включаются, если задан `TEST_DATABASE_URL`. Vitest
  подменяет `DATABASE_URL` на тестовую базу, поэтому рабочие данные не затрагиваются.
- Подготовить тестовую базу: `npm run db:test:deploy`; проверить статус миграций:
  `npm run db:test:status`. Обе команды отклонят URL, если он не указывает ровно
  на `tablehouse_test`.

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

## Безопасность

- Security headers заданы в `next.config.ts`: CSP, `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, а в production —
  `Strict-Transport-Security`.
- CSP намеренно мягкая: Next.js вставляет inline-скрипты и inline-стили, поэтому
  используются `'unsafe-inline'` и `'unsafe-eval'`. Политика блокирует сторонние
  скрипты, фреймы и объекты; более строгая nonce-политика потребует отдельной
  настройки раздачи HTML.
- Административные страницы и API закрыты от индексации: заголовок
  `X-Robots-Tag: noindex` для `/admin/*` и `/api/*`, `public/robots.txt`, а также
  `meta robots` на странице входа.
- Все административные API-маршруты обёрнуты в `withAdminApiAuth`: проверка
  сессии, same-origin для изменяющих запросов, проверка роли и единый формат
  ошибок. Неавторизованные запросы получают `401`, запрещённые роли — `403`.
- Публичные API не раскрывают stack trace, SQL и детали БД: необработанные ошибки
  логируются только по имени и возвращаются как `INTERNAL_ERROR`.

## Проверка работоспособности

`GET /api/health` проверяет доступность PostgreSQL:

- `200` и `{"status":"ok","checks":{"database":"ok"}}` — приложение и БД доступны;
- `503` и `{"status":"unavailable","checks":{"database":"unavailable"}}` — БД
  недоступна;
- другие методы возвращают `405`.

Ответ не содержит SQL, строк подключения, переменных окружения и текста ошибок.

```bash
curl -i http://localhost:3000/api/health
```

## Backend API

- `GET /api/availability?date=YYYY-MM-DD&guests=2` — доступные локальные слоты.
- `POST /api/reservations` — создание бронирования.
- `GET /api/health` — статус приложения и PostgreSQL.
- `GET /api/admin/analytics?range=7d|30d|90d` — агрегированная статистика за
  последние 7/30/90 локальных дней ресторана.
- `GET /api/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD` — то же для
  произвольного диапазона включительно (не более 366 дней). Параметры `range`
  и `from`/`to` взаимоисключающие, даты обязательны парой.
- Административные маршруты `/api/admin/*` требуют активной сессии сотрудника
  и подходящей роли; см. раздел «Роли сотрудников».

## Вход сотрудников и истёкшая сессия

- Страница входа: `/admin/login`.
- API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- Серверные страницы `/admin/*` используют `requireAdminPage(context, roles)` и
  перенаправляют на `/admin/login?returnTo=...` при отсутствии сессии. Если
  сотрудник вошёл, но его роль не открывает страницу, он попадает на
  `/admin?forbidden=1`.
- Клиентские запросы к `/api/admin/*`, получившие `401`, обрабатываются в Axios
  interceptor (`src/lib/api-client.ts`): выполняется один переход на страницу
  входа с сохранением `returnTo`. Повторные запросы и циклы исключены: страница
  входа не вызывает админские API, а параллельные `401` объединяются в один
  редирект. TanStack Query не повторяет запросы с `401`, `403` и `429`.
- Сессии stateless: logout удаляет cookie, но не отзывает уже скопированную cookie;
  каждый запрос перепроверяет сотрудника по БД. Срок cookie — 8 часов.

## Роли сотрудников

Роли хранятся в `StaffUser.role`, статус доступа — в `StaffUser.isActive`.
Cookie сессии содержит только `staffUserId`; роль и активность читаются из БД
на каждом запросе, поэтому смена роли или деактивация действуют немедленно.

| Раздел                | OWNER | MANAGER | HOST |
| --------------------- | :---: | :-----: | :--: |
| Обзор и бронирования  |  да   |   да    |  да  |
| Зал и столы (просмотр) |  да  |   да    |  да  |
| Изменение зала        |  да   |   да    | нет  |
| Аналитика             |  да   |   да    | нет  |
| Настройки ресторана   |  да   |   нет   | нет  |
| Сотрудники            |  да   |   нет   | нет  |

- Матрица прав задана в `src/lib/staff-roles.ts`; те же роли получают
  `requireAdminPage` и `withAdminApiAuth`.
- Просмотр схемы зала (`GET /api/admin/floor`) доступен всем ролям. Создание и
  изменение зон/столов и сохранение расположения (`PATCH /api/admin/floor/layout`)
  требуют права `floorManage` — только OWNER и MANAGER.
- Управление сотрудниками: `GET/POST /api/admin/staff`,
  `PATCH /api/admin/staff/[id]` (роль и активность),
  `PATCH /api/admin/staff/[id]/password`. Все три маршрута доступны только OWNER.
- Последнего активного OWNER нельзя понизить или деактивировать: проверка
  выполняется сервером в сериализуемой транзакции с блокировкой активных
  владельцев, поэтому два конкурентных понижения не могут оба пройти.
- Пароли новых сотрудников и при смене пароля хешируются bcrypt (cost 12) и
  должны содержать 12–128 символов.

## Аналитика

- Страница `/admin/analytics`, API `GET /api/admin/analytics`. Доступ — `analytics`
  (OWNER и MANAGER). HOST не видит пункт меню и получает `403` от API или
  редирект `/admin?forbidden=1` от SSR.
- Период — полуоткрытый интервал `[start, end)` локальных полуночей ресторана,
  поэтому бронь ровно в полночь учитывается один раз, а DST-переходы не создают
  пропусков и наложений. Пресеты 7/30/90 дней разрешаются на сервере в
  `Restaurant.timezone`.
- Основные показатели считаются по дате визита (`Reservation.startsAt`):
  количество броней, статусы, гости, среднее число гостей, доля отмен и неявок.
  Отдельно и явно подписан показатель «Создано за период» по `createdAt`: он не
  складывается с визитами, потому что гость может бронировать заранее.
- Гости и среднее число гостей учитывают только `PENDING` с активным hold,
  `CONFIRMED` и `COMPLETED`. `CANCELLED` и `NO_SHOW` остаются только в
  счётчиках статусов. Просроченные `PENDING` перед агрегацией переводятся в
  `CANCELLED` тем же сервисом, что и в остальных админских чтениях.
- Распределения по дням недели и часам используют локальное время ресторана;
  день недели нумеруется с понедельника. Все агрегаты считаются на сервере
  одним запросом списка броней периода плюс `count` по дате создания; в браузер
  не передаётся список бронирований.
- Финансовых показателей нет: в модели отсутствуют суммы заказов и оплаты.

## Ограничения

- Rate limit хранится в памяти процесса; для нескольких инстансов нужно общее
  хранилище (например, Redis).
- Сессии не отзываются централизованно до истечения cookie.
- Строгая CSP с nonce/hash не настроена; текущая политика сознательно разрешает
  inline-скрипты и стили, необходимые Next.js.
