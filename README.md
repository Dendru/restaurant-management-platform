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

- Node.js 22.12.0 или новее
- Локальный PostgreSQL 14 и созданная база `tablehouse`
- `DATABASE_URL` в локальном `.env` указывает на эту базу

## Установка и запуск

```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Приложение: [http://localhost:3000](http://localhost:3000)

## Проверки

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

`db:migrate` применяет локальные миграции и создаёт новую при изменении схемы;
после изменения схемы отдельно выполните `npm run db:generate`, так как Prisma 7
не генерирует клиент автоматически при миграции. Для production используется
`npm run db:deploy`. Seed можно запускать повторно, существующие записи не обновляются.
Тестовый сотрудник: `manager@tablehouse.test`; пароль хранится в БД только как
bcrypt-хеш. Для локального seed его можно задать переменной `SEED_STAFF_PASSWORD`.

## Backend API

- `GET /api/availability?date=YYYY-MM-DD&guests=2` — доступные локальные слоты.
- `POST /api/reservations` — создание бронирования с клиентом, датой, временем и количеством гостей.
- Интеграционные тесты используют отдельную PostgreSQL `tablehouse_test` через `TEST_DATABASE_URL`.
- Проверить/применить существующие миграции тестовой БД: `npm run db:test:status` и `npm run db:test:deploy`. Эти команды отклонят URL, если он не указывает ровно на `tablehouse_test`.

## Вход сотрудников

- Страница входа: `/admin/login`.
- API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- Для signed/encrypted cookie sessions требуется `SESSION_SECRET` длиной минимум 32 символа. В репозитории нет `.env.example`; задайте секрет только в локальном `.env`. Сгенерируйте его командой:

```bash
node --input-type=module -e "import { randomBytes } from 'node:crypto'; process.stdout.write(randomBytes(32).toString('base64url'))"
```

Добавьте полученное значение в локальный `.env` как `SESSION_SECRET=...`; не коммитьте его и не отправляйте в браузер.

- Создание первой учётной записи выполняется seed-командой: задайте `SEED_STAFF_PASSWORD` (16–128 символов), затем выполните `npm run db:seed`. В PowerShell: `$env:SEED_STAFF_PASSWORD = '<уникальный пароль>'`. Seed сохранит только bcrypt hash; при повторном запуске без переменной пароль не меняется.
- Будущие административные страницы могут использовать `requireAdminPage(context)` из `src/server/auth/guards`; API handlers оборачиваются в `withAdminApiAuth(handler)`. Изменяющие запросы должны присылать same-origin `Origin`/`Referer`.
- Ограничитель попыток сейчас хранит счётчики в памяти процесса. Для горизонтально масштабируемой production-среды потребуется общее хранилище rate-limit state.
- Сессии stateless: logout удаляет cookie браузера, но не может немедленно отозвать уже скопированную cookie; каждый запрос перепроверяет сотрудника по БД, срок cookie — 8 часов.
