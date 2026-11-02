# PROJECT_NOTES

Живой журнал архитектуры и решений. Обновляется после каждого этапа.

## Статус

- Текущий этап: **2.5 завершён — обновление Prisma и аудит зависимостей**
- Следующий этап: **3 — интерфейсы публичного бронирования и админки**
- Авторизация админки: запланирована на этап 6, обязательна до завершения проекта

## Продукт

Учебная SaaS-платформа для управления ресторанными бронированиями.

- Публичный мастер бронирования для гостей
- Административная панель: dashboard, reservations, floor plan, tables & zones
- Один демонстрационный ресторан в seed (мультитенантность не имитируется)

## Стек

- Next.js 16.4.3, Pages Router, React 19, TypeScript (`strict`)
- Tailwind CSS v4 (`@import "tailwindcss"`, токены через `@theme`)
- Axios, TanStack Query, React Hook Form, Zod, `@hookform/resolvers`
- Recharts — графики дашборда (этап 4)
- Prisma 7.10.1 + `@prisma/adapter-pg` + PostgreSQL 14; локальная база `tablehouse`
- `dotenv` — явная загрузка `.env` конфигурацией Prisma CLI
- Prisma Client сгенерирован в `src/generated/prisma`; singleton-модуль — `src/lib/prisma.ts`
- `bcryptjs` для bcrypt-хеширования seed-пароля; `tsx` для TypeScript seed
- `@js-temporal/polyfill` для явной timezone/DST арифметики; `libphonenumber-js` для проверки и нормализации номеров
- Vitest 5 + React Testing Library
- Zustand не используем, пока не появится обоснованная клиентская глобальность
- `bcryptjs` используется для хеширования seed-пароля; авторизация запланирована на этап 6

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

### Бронирование

- Публичное создание ставит статус `PENDING`
- Длительность по умолчанию: `Restaurant.defaultDurationMinutes` (план: 120)
- Гость выбирает дату и слот; `endsAt` считается на сервере

## Тесты

- Этап 0: запуск Vitest и smoke-тесты каркаса
- Бизнес-тесты добавляются вместе с сервисами
- Интеграционные тесты должны использовать отдельную PostgreSQL-базу через `TEST_DATABASE_URL`, не базу приложения
- Проверки алгоритмов, Zod и API работают без БД; добавлен интеграционный тест конкурентных запросов, запускаемый только с отдельной `TEST_DATABASE_URL`.
- Текущая среда не задаёт `TEST_DATABASE_URL`; integration test пропускается и не подключается к `tablehouse`.
- Последний локальный прогон: 30 тестов пройдены, 1 интеграционный тест пропущен из-за отсутствия отдельной БД.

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
4. **ESLint 9.39.5 deprecated.** Пакет тянется `eslint-config-next@16.4.3`. Отдельно мажорно не обновляем, чтобы не разъехаться с Next.
5. **`vite-tsconfig-paths` не используем.** Тянет deprecated `tsconfck`. Алиас `@` задан в `vitest.config.ts`.
6. **`@hookform/resolvers`.** В ТЗ не было, но это стандартный адаптер RHF + Zod; без него схемы пришлось бы дублировать вручную.
7. **Zustand не установлен** — по плану не нужен.
8. **npm audit сообщает 19 уязвимостей** в дереве зависимостей (16 moderate, 3 high). Автоматический `npm audit fix` не запускали, чтобы не менять версии за рамками этапа.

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
- Последние совместимые ESLint 9 (`9.39.5`), `eslint-config-next` для Next 16 (`16.4.3`) и TypeScript-ESLint (`8.72.1`) уже установлены. ESLint 10 сейчас несовместим с peer range `eslint-plugin-react@7.37.5`.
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

## Следующие этапы

- Публичный UI бронирования и интерфейсы админки.
- Авторизация сотрудников (запланирована на этап 6).
- Настроить отдельную PostgreSQL test database через `TEST_DATABASE_URL` и запустить пропущенный concurrency integration test.
