# PROJECT_NOTES

Живой журнал архитектуры и решений. Обновляется после каждого этапа.

## Статус

- Текущий этап: **6 завершён — финальная подготовка к публикации**
- Следующий этап: по необходимости, внешнее production-развёртывание
- Авторизация и роли: cookie хранит только id сотрудника; роль и активность
  перечитываются из БД на каждом запросе.

## Продукт

Учебная SaaS-платформа для управления ресторанными бронированиями.

- Публичный мастер бронирования для гостей
- Административная панель: dashboard, reservations, floor plan, tables & zones
- Один демонстрационный ресторан в seed (мультитенантность не имитируется)

## Стек

- Next.js 16.4.6, Pages Router, React 19, TypeScript (`strict`)
- Tailwind CSS v4 (`@import "tailwindcss"`, токены через `@theme`)
- Axios, TanStack Query, React Hook Form, Zod, `@hookform/resolvers`
- Recharts — графики аналитики (этап 5.3)
- Prisma 7.10.1 + `@prisma/adapter-pg` + PostgreSQL 14; локальная база `tablehouse`
- `dotenv` — явная загрузка `.env` конфигурацией Prisma CLI
- Prisma Client сгенерирован в `src/generated/prisma`; singleton-модуль — `src/lib/prisma.ts`
- `bcryptjs` для bcrypt-хеширования паролей; `iron-session` для encrypted stateless cookie sessions; `tsx` для TypeScript seed
- `@js-temporal/polyfill` для явной timezone/DST арифметики; `libphonenumber-js` для проверки и нормализации номеров
- Vitest 5 + React Testing Library
- Zustand не используем, пока не появится обоснованная клиентская глобальность
- `SESSION_SECRET` хранится только в локальном `.env`, не в репозитории и не в клиенте; длина не менее 32 символов.

## Принятые решения

### API и авторизация

- Публичные маршруты: `POST /api/reservations`, `GET /api/availability`
- Всё остальное (списки броней, tables, zones, analytics, мутации) — `/api/admin/*` и требует сессии
- Публичные ответы не содержат административные данные и персональные данные других клиентов
- Авторизация: bcrypt, httpOnly cookie, серверная сессия. Не localStorage и не клиентский флаг
- До этапа 6 админка может быть открыта локально. Перед финалом страницы `/admin/*` и `/api/admin/*` обязаны быть защищены

### Даты и время

- В БД бронирования хранятся в UTC (`startsAt`, `endsAt`)
- Слоты и отображение считаются в `Restaurant.timezone`
- Проверки прошедшей даты, начала слота и графика работы выполняются на сервере в таймзоне ресторана, не в таймзоне браузера

### Доступность стола

- Реализован `src/server/services/availability.ts`: проверяет активность ресторана, зоны и стола, вместимость, часы, слот-интервал и overlap с `PENDING`/`CONFIRMED`.
- Смежные интервалы разрешены: пересечение вычисляется как `existing.startsAt < requested.endsAt && existing.endsAt > requested.startsAt`.
- `src/server/services/restaurant-time.ts` строит local-time слоты по `Restaurant.timezone`, преобразует границы в UTC; несуществующие и неоднозначные DST-времена отклоняются.
- `Restaurant.isActive` добавлено отдельной additive migration `20261101155128_add_restaurant_is_active`; существующая строка получает default `true`.
- Создание использует serializable Prisma transaction, выбирает минимально подходящий свободный стол и повторяет serialization/deadlock errors максимум 3 раза; исчерпание попыток → HTTP 409.
- Уникальный `confirmationCode` генерируется криптографическим RNG; ошибки уникальности кода также ограниченно повторяются.

### Состояние и слои

- Server state — TanStack Query
- Формы — React Hook Form + Zod
- Фильтры админки — query-параметры URL
- API routes только HTTP; бизнес-логика в `src/server/services`
- Клиентские HTTP-функции в `src/services`
- Формат ответа: `{ success: true, data }` / `{ success: false, error: { code, message, details? } }`

### Реализованный backend этапа 2

- `GET /api/availability?date=YYYY-MM-DD&guests=N` — публичный endpoint доступных слотов.
- `POST /api/reservations` — публичное создание `PENDING` брони с автоматическим назначением одного подходящего стола.
- `src/schemas/reservation.ts` — строгие Zod-схемы query/body, календарной даты, времени, гостей, имени, телефона и комментария. Телефон приводится к E.164 до поиска/сохранения клиента.
- `src/lib/api-response.ts` — общий formatter success/error envelopes; API routes не обращаются к Prisma.
- `src/server/services/reservations.ts` — проверяет график/время/ёмкость/конфликты, повторно использует клиента по normalized phone и создаёт бронь в UTC.
- Неавторизованные публичные routes возвращают только сведения о доступных временах и созданной брони, без данных клиента/стола.

### Публичный интерфейс этапа 3

- Страница `/` получает активный ресторан через server-side service `getPublicRestaurantProfile`; в клиентский bundle Prisma не попадает.
- Пошаговая форма в `src/features/reservations/booking-form.tsx`: выбор даты/гостей/слота, контактные данные, проверка сводки, отправка и состояние созданной заявки.
- Доступность хранится в TanStack Query, загружается через Axios client service `src/services/reservations.ts` и обновляется при изменении даты/гостей.
- Контактная форма использует общую Zod-схему backend для имени, телефона/E.164 и комментария; номер нормализуется перед отображением сводки.
- POST отправляется в существующий `/api/reservations`. Ошибки 400, 409, network и 5xx показываются отдельно; 409 возвращает к выбору времени и обновляет availability.
- После успеха отображаются время в `Restaurant.timezone`, число гостей и `confirmationCode`. Статус `PENDING` явно описан как заявка, ожидающая подтверждения сотрудником.
- Поля Restaurant не содержат адреса или описания, поэтому интерфейс не выдумывает их и показывает только название и фактические часы работы.
- UI проверен в браузере на 375 и 1280 px; горизонтального переполнения не обнаружено. Полный browser flow с реальным GET/POST выполнен на `tablehouse_test`; запись тестового гостя после проверки удалена.

### Авторизация этапа 4.1

- Добавлена страница `/admin/login`; при уже действительной сессии SSR перенаправляет сотрудника на безопасный `returnTo`.
- API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`. Ответы используют общий API envelope; наружу возвращаются только `id` и `email`.
- Login валидируется `loginSchema`; email нормализуется в lowercase, пароль проверяется `bcryptjs.compare`. Для неизвестного email выполняется dummy bcrypt compare, а ответ совпадает с неверным паролем.
- Сессии реализованы `iron-session@9.0.1`: cookie содержит только `staffUserId`, зашифрована/подписана библиотекой, HttpOnly, SameSite=Lax, Path=/, TTL 8 часов, Secure в production.
- `SESSION_SECRET` обязателен, минимум 32 символа. Локальное значение хранится в ignored `.env`; `.env.example` в проекте отсутствует, поэтому инструкция дана в README.
- POST login/logout проверяют same-origin Origin/Referer; в production разрешён только HTTPS origin. API guard повторно проверяет сотрудника по БД перед каждым защищённым запросом.
- `src/server/auth/guards.ts`: `requireAdminPage(context)` для `getServerSideProps` и `withAdminApiAuth(handler)` для будущих административных API. Внешние/не-admin redirect targets отклоняются.
- Rate limit: максимум 5 неуспешных попыток на адрес/email и 20 на адрес в 15 минут; ключи хешируются перед хранением в памяти.
- Ограничения: rate limiter process-local и сбрасывается при рестарте/не разделяется между несколькими инстансами; для горизонтального production deployment потребуется общий store. Stateless cookie нельзя немедленно отозвать после копирования; аккаунт проверяется по БД при каждом запросе, cookie истекает через 8 часов.
- Первого сотрудника создаёт существующий seed только при заданном `SEED_STAFF_PASSWORD` (16–128 символов). Повторный запуск не меняет hash, если переменная не задана или пароль уже совпадает. Явно заданный новый пароль ротирует hash.
- Prisma schema/migrations не менялись.

### RBAC и сотрудники этапа 5.1

- Добавлен enum `StaffRole` (`OWNER`, `MANAGER`, `HOST`) и поля
  `StaffUser.role` (по умолчанию `MANAGER`) и `StaffUser.isActive`.
- Миграция `20261115080036_add_staff_roles_and_status` не удаляет данные:
  существующие аккаунты получают `MANAGER`, затем один аккаунт (seed-менеджер или
  самый ранний по `createdAt`) повышается до `OWNER`. Перед миграцией сделаны
  `pg_dump` dev и test баз.
- Матрица прав `src/lib/staff-roles.ts`: бронирования — все роли; просмотр зала —
  все роли; изменение зала (`floorManage`) — OWNER и MANAGER; настройки и
  сотрудники — только OWNER.
- `withAdminApiAuth` принимает `{ roles }`; неавторизованные получают `401`,
  недостаточная роль — `403 FORBIDDEN`. `requireAdminPage` принимает роли и
  отправляет сотрудника без доступа на `/admin?forbidden=1`.
- Вход читает роль из БД и отклоняет деактивированных тем же generic `401`, что и
  неверный пароль. `getStaffIdentityById` возвращает `null` для неактивных, из-за
  чего текущая сессия деактивированного сотрудника сразу перестаёт работать.
- Сервис `src/server/services/staff.ts`: список, создание, смена роли/статуса,
  смена пароля. Последний активный OWNER защищён сериализуемой транзакцией с
  `SELECT ... FOR UPDATE` по активным владельцам и повтором при конфликте.
- API: `GET/POST /api/admin/staff`, `PATCH /api/admin/staff/[id]`,
  `PATCH /api/admin/staff/[id]/password`; все только для OWNER.
- UI: страница `/admin/staff`, роль в шапке, скрытие недоступных разделов,
  действия по роли. Серверная защита не зависит от скрытия кнопок.
- Seed создаёт первого сотрудника сразу с ролью `OWNER`.

### Floor Plan этапа 5.2

- Схема зала хранит координаты в `Table.posX/posY/width/height` (логические
  единицы зоны 1200×600) и форму `Table.shape` (`ROUND`/`RECT`). Миграция
  `20261115082016_add_table_floor_layout` additive: новые поля имеют безопасные
  defaults, а существующие столы разложены сеткой 4 в ряд.
- `src/lib/floor-layout.ts` содержит размеры рабочей области, min/max размеров
  стола, clamp к границам, snap и поиск свободного слота для нового стола.
- `PATCH /api/admin/floor/layout` принимает массив
  `{ id, zoneId, posX, posY, width, height, shape }`. Zod проверяет границы,
  размеры и уникальность столов; сервис в одной транзакции проверяет, что все
  столы и зоны принадлежат ресторану, и обновляет всё или ничего.
- `GET /api/admin/floor` возвращает layout и занятость: стол занят, если на
  текущий момент есть `CONFIRMED` или `PENDING` с активным `holdExpiresAt`.
  Истёкшие PENDING не блокируют стол.
- UI `/admin/floor`: зоны вертикальным стеком, Canvas с масштабом 50–125%,
  Pointer Events для мыши и сенсора, перенос между зонами, стрелки для точного
  сдвига, Esc и «Отменить изменения» для отмены, индикатор несохранённых
  изменений. Выбранный стол можно перекрасить в круглый/прямоугольный, изменить
  размер и зону.
- HOST видит схему и занятость, но все мутации закрыты `floorManage` на сервере;
  в UI формы и кнопки редактирования скрыты. Существующие CRUD-формы зон и
  столов сохранены; новый стол без координат сервер ставит на свободный слот.
- Перед миграцией сделаны `pg_dump` резервные копии dev и test баз.

### Аналитика этапа 5.3

- Право `analytics` добавлено в `src/lib/staff-roles.ts`: OWNER и MANAGER.
  HOST не видит пункт «Аналитика» в `AdminShell`; API возвращает `403`, SSR
  страница перенаправляет на `/admin?forbidden=1`.
- `src/server/services/analytics-time.ts` — границы периода и локальные бакеты:
  `resolveLocalDateRange` строит полуоткрытый `[start, endExclusive)` из двух
  локальных дат (обе включительно) в `Restaurant.timezone`;
  `resolveTrailingLocalDates` считает последние N локальных дней, включая
  сегодняшний по ресторану; `getLocalDateParts` возвращает локальные дату,
  день недели (0 = понедельник) и час. Локальная полночь разрешается Temporal
  с `disambiguation: "compatible"`, поэтому DST-переход ровно в полночь не
  ломает непрерывность интервала.
- `src/server/services/admin-analytics.ts` — `getAdminAnalytics`.
  Пресеты 7/30/90 дней разрешаются на сервере (клиент не знает TZ). Перед
  агрегацией вызывается `expireStalePendingReservations` в границах периода:
  просроченный `PENDING` не считается ожидающим и не попадает в гостей.
  Затем два запроса параллельно: `findMany` по `startsAt` в `[start, end)` с
  минимальным `select` (`startsAt`, `status`, `guestCount`) и `count` по
  `createdAt` в тех же границах. Агрегация выполняется в памяти процесса, в
  браузер уходят только готовые ряды и счётчики.
- Семантика показателей:
  - `bookings` — все брони с визитом в периоде, независимо от статуса.
  - `statusCounts` — текущие статусы этих же броней.
  - `created` — брони, созданные в периоде; отдельный показатель, не
    складывается с визитами.
  - `guests` — сумма `guestCount` по `PENDING` (активный hold), `CONFIRMED` и
    `COMPLETED`; `averageGuests` — она же, делённая на `expectedBookings`
    (0 при отсутствии таких броней).
  - `cancelRate`/`noShowRate` — проценты от `bookings`, один знак после запятой.
  - `daily` — заполненный нулями ряд на каждый локальный день периода, с
    `total` и `confirmed`; `weekdays` — 7 элементов, `hours` — 24 элемента,
    тоже нулевые при отсутствии данных.
- API `GET /api/admin/analytics`: Zod-схема `adminAnalyticsQuerySchema`
  принимает либо `range` (`7d`/`30d`/`90d`), либо пару `from`/`to`; смешивать
  нельзя, неполная пара и `from > to` отклоняются с 400. Верхняя граница
  диапазона — 366 дней (`INVALID_ANALYTICS_RANGE`). Query строгая: лишние
  параметры, включая `restaurantId`, отклоняются. `restaurantId` берётся
  только из `getAdminRestaurant` по авторизованной сессии.
- UI `/admin/analytics`: пресеты и произвольный диапазон через query-параметры,
  KPI-карточки, пояснения семантики, состояния загрузки/ошибки/пустого периода
  и нулевые значения. Графики (Recharts) подключаются через `next/dynamic` с
  `ssr: false`, чтобы измеритель контейнера работал только в браузере.
- Миграции не требовались: используются существующие поля `Reservation`
  (`startsAt`, `createdAt`, `status`, `guestCount`, `holdExpiresAt`).
- Проверки этапа: `npm test` (37 файлов, 255 тестов), `npm run typecheck`,
  `npm run lint`, `npm run build` — пройдены. Агрегация дополнительно сверена
  с dev-базой на пресете 7 дней и диапазоне `2026-01-01..2026-11-15`.

### Production-подготовка этапа 6

- Seed разделён на «инфраструктурный» (ресторан и первый OWNER) и
  демонстрационный. Demo-данные включаются `SEED_DEMO_DATA`, по умолчанию
  `true` вне production и `false` при `NODE_ENV=production`. Для production
  дополнительно требуется `SEED_ALLOW_DEMO_IN_PRODUCTION=true`, поэтому
  деплойный seed не может случайно добавить демо-столы и брони в рабочую базу.
- `SEED_STAFF_EMAIL` задаёт email первого OWNER (по умолчанию
  `manager@tablehouse.test`); при создании нового аккаунта в production email
  обязан быть задан явно. Пароль по-прежнему берётся только из
  `SEED_STAFF_PASSWORD` и хранится как bcrypt-хеш.
- Повторный seed обновляет только демонстрационные брони `TH-DEMO-*`
  (даты, статусы, hold), чтобы демо оставалось актуальным. Реальные брони и
  остальные сотрудники не изменяются.
- `src/lib/env.ts` отклоняет placeholder `SESSION_SECRET` из `.env.example`
  при `NODE_ENV=production`; локально и в тестах он остаётся допустимым.
- Login rate limit теперь использует общий `getClientAddress`, учитывающий
  `TRUSTED_PROXY_HOPS`, как публичные endpoints. Иначе за reverse proxy все
  сотрудники попадали бы в один bucket по адресу прокси.
- CSP в production оставляет `connect-src 'self'`; websocket-источники нужны
  только для dev HMR.
- Удалены неиспользуемые scaffold-ассеты Next.js из `public/`.
- README дополнен архитектурой, возможностями, seed-режимами, первым OWNER и
  инструкцией production-развёртывания (миграции, build/start, HTTPS,
  `TRUSTED_PROXY_HOPS`, healthcheck).
- Миграции этапа 6 не добавлялись: схема БД не менялась.
- Проверки этапа: `npm test` (37 файлов, 257 тестов), `npm run typecheck`,
  `npm run lint`, `npm run build`, `prisma migrate status` в dev и test БД,
  повторный seed, production seed с demo и без demo, а также ручные smoke-тесты
  production-сборки и dev-сервера (публичная бронь, вход OWNER, все разделы
  админки, health при доступной и недоступной БД).

### Обновление безопасности Next.js

- `next` и `eslint-config-next` обновлены с `16.4.3` до `16.4.6` (ветка
  `chore/upgrade-nextjs-security`). `16.4.5` — исправляющий релиз для
  security advisory от ноября 2026, `16.4.6` — более новый стабильный патч
  той же ветки. React, Prisma, Recharts и остальные зависимости не менялись.
- Код приложения не потребовал изменений: Pages Router, API routes,
  `next.config.ts`, CSP и security headers, сессии и админские страницы
  работают без правок.
- Проверки после обновления: `npm ci`, `npm run db:generate`, `npm test`
  (37 файлов, 257 тестов), `npm run typecheck`, `npm run lint`, `npm run build`
  и smoke-тест production-сборки на отдельной временной базе.

### Бронирование

- Публичное создание ставит статус `PENDING`
- Длительность по умолчанию: `Restaurant.defaultDurationMinutes` (план: 120)
- Гость выбирает дату и слот; `endsAt` считается на сервере

## Тесты

- Этап 0: запуск Vitest и smoke-тесты каркаса
- Бизнес-тесты добавляются вместе с сервисами
- Интеграционные тесты используют отдельную PostgreSQL-базу `tablehouse_test` исключительно через `TEST_DATABASE_URL`, не базу приложения
- Проверки алгоритмов, Zod и API работают без БД; добавлен интеграционный тест конкурентных запросов, запускаемый только с отдельной `TEST_DATABASE_URL`.
- Vitest загружает env конфигурацию программно и отказывает до запуска, если `TEST_DATABASE_URL` не указывает ровно на `tablehouse_test`.
- Конкурентный integration test выполняется повторно: одновременно отправляются 2 брони на один стол; одна создаётся, другая получает ожидаемый `BOOKING_CONFLICT`.
- Последний локальный прогон: 68 тестов пройдено, 0 пропущено.

## Этап 0

### Сделано

- Репозиторий `Desktop/restaurant-management-platform`
- Next.js 16 Pages Router + TypeScript + Tailwind v4
- Модульные каталоги: `components`, `features`, `hooks`, `lib`, `services`, `server/services`, `schemas`, `types`, `pages`
- Axios instance, типы API-конверта, QueryClient provider
- Vitest + RTL; интеграционные тесты используют отдельный `TEST_DATABASE_URL`
- Стартовая публичная страница и палитра продукта
- Удалён шаблонный `/api/hello`

### Проблемы и обходы

1. **Vitest 5 vs `@types/node@^20`.** Vitest 5 объявляет peer `@types/node@^22 || >=24`. Используется `@types/node@22.20.5` и Node.js 22.17.0; `--legacy-peer-deps` не использовали.
2. **Prisma установлена на этапе 0.** Модели, миграция и seed реализованы на этапе 1; подробности ниже.
3. **Tailwind v4, не v3.** Это шаблон Next.js 16 (`@tailwindcss/turbopack`). API токенов — `@theme`, не `tailwind.config.js`. Для учебной цели достаточно; откат на v3 не делаем без причины.
4. **ESLint 9.39.5 deprecated.** Пакет тянется `eslint-config-next@16.4.6`. Отдельно мажорно не обновляем, чтобы не разъехаться с Next.
5. **`vite-tsconfig-paths` не используем.** Тянет deprecated `tsconfck`. Алиас `@` задан в `vitest.config.ts`.
6. **`@hookform/resolvers`.** В ТЗ не было, но это стандартный адаптер RHF + Zod; без него схемы пришлось бы дублировать вручную.
7. **Zustand не установлен** — по плану не нужен.
8. **Первоначальный npm audit** сообщал 19 уязвимостей (16 moderate, 3 high); 3 high устранены обновлением Prisma на этапе 2.5, 16 moderate в dev tooling пока остаются. `npm audit fix --force` не запускали.

## Этап 1 — PostgreSQL и Prisma

### Реализовано

- Модели `Restaurant`, `Zone`, `Table`, `Customer`, `Reservation`, `StaffUser` и enum `ReservationStatus` с пятью статусами.
- Связи ресторана с зонами, столами и бронями; зоны со столами; клиент и опциональный стол с бронями.
- UUID primary keys, уникальные email и confirmation code, уникальные имена зон/столов в ресторане, индексы для FK и типовых выборок.
- `onDelete: Restrict` для ресторана, зоны и клиента; `SetNull` для удалённого стола, чтобы сохранить бронь.
- Первая миграция `20261101153632_init` создана и применена к PostgreSQL `tablehouse`.
- Seed с upsert: 1 ресторан, 3 зоны, 18 столов, 12 клиентов, 24 брони со всеми статусами и 1 сотрудник `manager@tablehouse.test`.
- Пароль сотрудника хешируется bcrypt (`bcryptjs`, cost 12); в БД сохраняется только `passwordHash`. Для локального seed можно передать `SEED_STAFF_PASSWORD`.
- Общий Prisma Client использует singleton на `globalThis` вне production для Next.js dev hot reload.

### Команды базы данных

- `npm run db:generate` — генерация Prisma Client.
- `npm run db:migrate` — локальная миграция через Prisma Migrate; при новых изменениях Prisma запросит имя миграции.
- `npm run db:deploy` — применение уже созданных миграций.
- `npm run db:seed` — идемпотентный seed и вывод фактических количеств записей.

### Проверки этапа 1

- `npx prisma validate` — пройдено.
- `npm run db:generate` — пройдено, Prisma Client 6.19.3 сгенерирован.
- `npm run db:migrate` — миграция создана и применена; статус БД синхронизирован.
- `npm run db:seed` — пройдено дважды; counts после повторного запуска: 1 ресторан, 3 зоны, 18 столов, 12 клиентов, 24 брони, 1 сотрудник.
- Подключение подтверждено применением миграции и запросами через Prisma Client.
- `npm run typecheck`, `npm run lint`, `npm test` (2 теста), `npm run build` — пройдены.

## Аудит зависимостей этапа 2.5

- Исходный `npm audit`: 19 findings, включая 3 high по цепочке `prisma@6.19.3 → @prisma/config@6.19.3 → deepmerge-ts@7.1.5` и 16 moderate по цепочкам ESLint/TypeScript-ESLint → `minimatch`.
- Prisma CLI была `devOptional` из-за optional peer `@prisma/client`, поэтому npm также включал Prisma config chain в `npm audit --omit=dev`.
- Prisma и `@prisma/client` обновлены до стабильной 7.10.1; добавлен `@prisma/adapter-pg`. High findings устранены.
- Финальный `npm audit --json`: 16 moderate, 0 high, 0 critical. Все оставшиеся findings относятся к development tooling. Production-only audit по приложению не показывает уязвимостей.
- Последние совместимые ESLint 9 (`9.39.5`), `eslint-config-next` для Next 16 (`16.4.6`) и TypeScript-ESLint (`8.72.1`) уже установлены. ESLint 10 сейчас несовместим с peer range `eslint-plugin-react@7.37.5`.
- `minimatch` advisory `GHSA-g3hv-75wg-m249` затрагивает установленный `minimatch@3.1.5` и вложенный `@typescript-eslint/typescript-estree/node_modules/minimatch@10.2.6`; обе версии ниже исправленной `11.0.1`. npm относит к 16 moderate affected records также `eslint`, `eslint-config-next`, `typescript-eslint`, `@next/eslint-plugin-next`, `@eslint-community/eslint-utils`, `@eslint/config-array`, `@eslint/eslintrc`, `@typescript-eslint/eslint-plugin`, `@typescript-eslint/parser`, `@typescript-eslint/type-utils`, `@typescript-eslint/typescript-estree`, `@typescript-eslint/utils`, `eslint-plugin-import`, `eslint-plugin-jsx-a11y` и `eslint-plugin-react`.
- Исправленная `minimatch` 11 меняет major API; потребители запрашивают ветки 3.x или 10.x. ESLint 10 также несовместим с текущим peer range `eslint-plugin-react@7.37.5`. `npm audit fix --dry-run` показывает downgrade до ESLint 4 как remedy. Overrides и `npm audit fix --force` не применялись.

## Этап 2.5 — Prisma 7

- Prisma CLI и Client закреплены на 7.10.1; Prisma 8 RC не устанавливался.
- Используется уже существовавший `prisma-client` generator и output `src/generated/prisma`; datasource URL хранится в `prisma.config.ts`, `engine: "classic"` удалён как неподдерживаемый в v7.
- Добавлен общий `createPrismaClient()` с `PrismaPg`; pool limits/timeouts заданы явно. App singleton и seed используют общий helper.
- Package переведён в ESM (`"type": "module"`); `dotenv` объявлен прямой dev dependency.
- Prisma 7 больше не запускает generate автоматически при migrate; после изменения схемы запускать `npm run db:generate` отдельно.
- Seed использует no-op update для существующих записей. Даты бронирований задаются относительно даты первого seed; для первичного заполнения доступен `SEED_BASE_DATE`.
- Перед обновлением сохранены counts и SHA-256 snapshots таблиц; после обновления counts совпали, повторный seed не изменил snapshots. Миграции не пересоздавались; `migrate status` подтверждает обе миграции.

### Проверки этапа 2.5

- `npm install` — завершилась успешно; manifest и lockfile синхронизированы.
- `npx prisma validate`, `npm run db:generate`, `npx prisma migrate status`, `npm run db:seed` — пройдены; 2 миграции синхронизированы, counts seed не изменились после повторного запуска.
- `npm run typecheck`, `npm run lint`, `npm test` (30 passed, 1 gated integration skipped), `npm run build` — пройдены.
- `npm audit --json` — 16 moderate, 0 high, 0 critical; `npm audit --omit=dev` — 0 production findings.

## Этап 2.6 — Integration database

- Добавлен `prisma.test.config.ts`: test migration commands читают только `TEST_DATABASE_URL` и прекращают работу, если имя базы не `tablehouse_test`.
- Добавлены `npm run db:test:status` и `npm run db:test:deploy`; существующие миграции применены через `prisma migrate deploy` к `tablehouse_test`.
- Обе базы проверены отдельно: `tablehouse` и `tablehouse_test` имеют 2 применённые миграции и актуальную схему.
- Integration test запущен дважды, оба раза прошёл.
- До и после двух запусков integration test сравнены counts и SHA-256 snapshots всех шести бизнес-таблиц основной `tablehouse`; все значения совпали. Тест использовал `TEST_DATABASE_URL`, не основную базу.
- Проверки этапа: `npx prisma validate`, `npm run typecheck`, `npm run lint`, `npm test` (31/31), `npm run build` — пройдены.

### Проверки этапа 3

- Добавлены RTL-тесты страницы и booking flow: загрузка/retry слотов, смена даты и гостей, валидация контакта, review, success/PENDING, 400, 409 и network error.
- Последний полный `npm test`: 41 тест пройден, 0 пропущено, включая backend concurrency integration test.
- `npm run typecheck`, `npm run lint`, `npm run build` — пройдены.

### Проверки этапа 4.1

- Auth tests покрывают login success/invalid credentials, неизвестного сотрудника, email validation, cookie flags/TTL, session lookup/stale session, logout, login rate limits, safe redirects, GSSP/API guards, CSRF, HTTP 400/401/403/429 и UI redirect/error states.
- HTTP smoke flow с локальной тестовой учётной записью: login 200, `/me` возвращает только identity, logout 200 и удаляющий cookie, `/me` без cookie возвращает 401; ответ не содержит `passwordHash`.
- Последний полный `npm test`: 68 тестов пройдено, 0 пропущено.
- `npx prisma validate`, `npm run typecheck`, `npm run lint`, `npm test` и `npm run build` — проверены для этапа 4.1.

### Проверки этапа 5.3

- `analytics-time.test.ts`: полуоткрытые границы, включительные локальные даты,
  переходы DST весной и осенью, несуществующая/повторяющаяся полночь,
  ограничение в 366 дней, локальные дата/день недели/час.
- `admin-analytics.test.ts`: агрегация KPI и статусов, фильтрация по дате визита,
  пустой период с нулевыми рядами, произвольный диапазон, просроченный
  `PENDING` → `CANCELLED`, изоляция по `restaurantId`, отказ на некорректных
  диапазонах до запросов к БД, локальная полночь.
- `tests/admin-api.test.ts`: пресеты и произвольные даты, 400 на неполные и
  обратные диапазоны, 405 на `POST`, HOST → `403` без вызова сервиса,
  MANAGER/OWNER → `200`.
- `tests/rbac.test.ts` и `src/schemas/admin.test.ts`: право `analytics`, строгая
  схема запроса, запрет `restaurantId` от клиента.
- Итог: `npm test` — 37 файлов, 255 тестов; `npm run typecheck`, `npm run lint`,
  `npm run build` — пройдены; в сборке присутствуют `/admin/analytics` и
  `/api/admin/analytics`.

## Следующие этапы

- Административная панель.
