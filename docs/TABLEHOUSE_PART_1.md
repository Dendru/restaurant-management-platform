# Tablehouse. Часть 1. Архитектура проекта и устройство веб-приложения

Учебный разбор реального репозитория **Tablehouse** (`restaurant-management-platform`) для начинающего frontend-разработчика.

Документ опирается на исходный код, а не только на README. Если в журнале `PROJECT_NOTES.md` этап описан иначе, чем в файлах, **приоритет у исходников**.

---

## Как читать этот документ

1. Сначала смотрите схему и путь к файлу.
2. Затем читайте короткий фрагмент кода.
3. После фрагмента — простыми словами, что делает код, и разбор синтаксиса.
4. В конце раздела — зачем так сделано и как кусок связан с остальным приложением.

**Реализовано** — есть страница, API, сервис или тест в репозитории.  
**Запланировано / не реализовано** — упомянуто в README/`PROJECT_NOTES.md`, стоит в зависимостях или показано заглушкой в UI, но рабочего кода нет.

---

## 1. Что это за приложение и какие функции есть

Tablehouse — учебная SaaS-платформа для **одного демонстрационного ресторана**. Гость оставляет заявку на стол. Сотрудник входит в панель и видит заявки, может подтвердить или отклонить их.

Мультитенантности (несколько независимых ресторанов как отдельные арендаторы) **нет**: seed создаёт один ресторан `Tablehouse Demo`. Код всегда берёт первый активный ресторан (`findFirst` + `isActive: true`).

### 1.1. Реализовано сейчас

| Для кого | Что умеет | Где в коде |
| --- | --- | --- |
| Гость | Публичная страница бронирования `/` | `src/pages/index.tsx` |
| Гость | Пошаговая форма: дата/гости/слот → контакты → сводка → заявка | `src/features/reservations/booking-form.tsx` |
| Гость | Список свободных слотов | `GET /api/availability` |
| Гость | Создание заявки со статусом `PENDING` | `POST /api/reservations` |
| Гость | Код подтверждения заявки (`confirmationCode`) | ответ `createReservation` |
| Сотрудник | Страница входа `/admin/login` | `src/pages/admin/login.tsx` |
| Сотрудник | Сессия в httpOnly cookie | `POST /api/auth/login`, `logout`, `GET /api/auth/me` |
| Сотрудник | Обзор за дату: счётчики и ближайшие брони | `/admin`, `GET /api/admin/dashboard` |
| Сотрудник | Список броней, фильтры, смена статуса | `/admin/reservations` |
| Система | Модели ресторана, зон, столов, клиентов, броней, сотрудника | `prisma/schema.prisma` |
| Система | Повторяемый seed (1 ресторан, 3 зоны, 18 столов, 12 клиентов, 24 брони, 1 сотрудник) | `prisma/seed.ts` |

Публичная заявка **не считается подтверждённой бронью**. UI прямо пишет: сотрудник должен подтвердить её отдельно. Подтверждение делается в админке переходом `PENDING → CONFIRMED`.

### 1.2. Есть в стеке или в тексте плана, но в UI/логике не доведено

- **План зала** — в шапке админки пункт «План зала» с `aria-disabled` и подписью «Будущий этап» (`src/features/admin/admin-shell.tsx`). Страницы и API схемы зала нет.
- **Управление столами и зонами** — модели `Zone` и `Table` есть, публичный и админский UI для их редактирования нет.
- **Графики аналитики (Recharts)** — пакет `recharts` указан в `package.json`, импортов в `src/` нет. Дашборд показывает числа карточками, не графиками.
- **Zustand** — в `PROJECT_NOTES.md` явно: не используем, пока нет клиентской глобальности.
- **Регистрация сотрудника и восстановление пароля** — не входят в этап авторизации.
- **Email/SMS гостю** — нет.
- **Горизонтально общее хранилище rate-limit** — сейчас счётчики в памяти процесса (`src/server/auth/login-rate-limit.ts`).

### 1.3. Стек, который реально стоит в `package.json`

- Next.js 16.4.3, **Pages Router** (папка `src/pages`), React 19.3.0, TypeScript `strict`.
- Tailwind CSS 4 (`src/styles/globals.css`, токены через `@theme`).
- Axios, TanStack Query, React Hook Form, Zod, `@hookform/resolvers`.
- Prisma 7 + `@prisma/adapter-pg` + PostgreSQL.
- `iron-session`, `bcryptjs`, `@js-temporal/polyfill`, `libphonenumber-js`.
- Vitest + React Testing Library.

---

## 2. Архитектура проекта и назначение директорий

Приложение — **монолит Next.js**: один процесс отдаёт HTML-страницы и HTTP API. Браузер не ходит в PostgreSQL. Браузер вызывает `/api/...`, а API вызывает серверные сервисы, те — Prisma.

```mermaid
flowchart TB
  subgraph browser [Браузер]
    Pages["Страницы Pages Router"]
    Features["features/* — формы и оболочка"]
    ClientServices["src/services — Axios-функции"]
    Query["TanStack Query"]
  end

  subgraph next [Процесс Next.js]
    App["_app.tsx — шрифты и QueryClient"]
    Api["pages/api — HTTP-обработчики"]
    ServerServices["src/server/services"]
    Auth["src/server/auth"]
    Schemas["src/schemas — Zod"]
    PrismaLib["src/lib/prisma.ts"]
  end

  subgraph db [PostgreSQL]
    PG[(tablehouse)]
  end

  Pages --> Features
  Features --> Query
  Query --> ClientServices
  ClientServices -->|"HTTP /api"| Api
  App --> Pages
  Api --> Schemas
  Api --> Auth
  Api --> ServerServices
  ServerServices --> PrismaLib
  PrismaLib --> PG
```

### 2.1. Карта каталогов

Корень репозитория — не исходники приложения. Исходники лежат в `src/`. Алиас `@/` в `tsconfig.json` указывает на `./src/*`, поэтому импорт `@/lib/api-client` читается как `src/lib/api-client.ts`.

| Путь | Назначение | Состояние |
| --- | --- | --- |
| `src/pages/` | Маршруты UI и API. Имя файла = URL | Заполнено |
| `src/features/` | Крупные куски UI, привязанные к сценарию (бронь, логин, оболочка админки) | 3 модуля |
| `src/services/` | **Клиентские** функции HTTP. Можно импортировать в компоненты | reservations, auth, admin |
| `src/server/services/` | **Серверная** бизнес-логика и Prisma. Не должна попадать в клиентский бандл без осторожности | reservations, availability, admin, auth, time, profile |
| `src/server/auth/` | Сессия, CSRF/same-origin, rate-limit, guards страниц и API | Реализовано |
| `src/schemas/` | Zod-схемы: общая правда о форме данных на клиенте и сервере | reservation, auth, admin |
| `src/lib/` | Инфраструктура: Axios, QueryClient, Prisma singleton, формат JSON-ответа | Реализовано |
| `src/types/` | Типы API-конверта и enum статусов для клиента | Реализовано |
| `src/styles/` | Глобальные стили и продуктовые классы кнопок/полей | `globals.css` |
| `prisma/` | Схема БД, миграции, seed | Реализовано |
| `tests/` | HTTP/страничные тесты на уровне API и RTL | Есть |
| `src/components/` | В `PROJECT_NOTES` каталог заложен на этапе 0 | **Папки в репозитории нет** |
| `src/hooks/` | То же | **Папки нет**; хуки живут внутри feature-компонентов |
| `src/generated/prisma/` | Сгенерированный Prisma Client (`npm run db:generate`) | Не правится руками |

Разделение `src/services` и `src/server/services` — главное архитектурное правило проекта:

- Файл в `src/services` знает URL и Axios, **не знает** Prisma.
- Файл в `src/server/services` знает БД и правила, **не знает** React.
- Файл в `src/pages/api` знает HTTP-метод и статус-коды, почти не содержит бизнес-правил.

---

## 3. Next.js Pages Router: страницы, `_app`, `_document`, API Routes

Этот проект **не использует App Router** (`app/page.tsx`). Маршруты строятся из файлов в `src/pages`.

Правило: `src/pages/index.tsx` → `/`, `src/pages/admin/login.tsx` → `/admin/login`, `src/pages/api/availability.ts` → `/api/availability`.

Динамический сегмент: `src/pages/api/admin/reservations/[id]/status.ts` → `/api/admin/reservations/:id/status`. Квадратные скобки — синтаксис Next.js: `id` попадёт в `request.query.id`.

### 3.1. `_app.tsx` — оболочка каждого экрана

Файл: `src/pages/_app.tsx`.

```18:27:src/pages/_app.tsx
export default function App({ Component, pageProps }: AppProps) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <div className={`${sans.variable} ${serif.variable} font-sans`}>
        <Component {...pageProps} />
      </div>
    </QueryClientProvider>
  );
}
```

**Простыми словами.** Next.js рендерит текущую страницу как `Component` и передаёт ей `pageProps` (то, что вернул `getServerSideProps`). `_app` оборачивает все страницы: шрифты, CSS, один `QueryClient` на вкладку.

**Синтаксис.**

- `AppProps` — тип из Next.js: `{ Component, pageProps }`.
- `useState(createQueryClient)` — в `useState` передана **функция**, не вызов `createQueryClient()`. React вызовет её один раз при монтировании. Если написать `useState(createQueryClient())`, клиент создался бы сразу и мог бы создаваться лишний раз при рендере.
- `` `${sans.variable}` `` — шаблонная строка. CSS-переменные шрифтов Inter и Playfair попадают на обёртку.
- `{...pageProps}` — spread: все ключи объекта становятся пропсами страницы. Для `/` это `{ restaurant }`.

**Зачем.** Query-кэш должен жить выше всех страниц. Иначе при переходе `/admin` → `/admin/reservations` кэш создался бы заново. Шрифты через `next/font/google` подключаются один раз, без ручного `<link>` в каждой странице.

### 3.2. `_document.tsx` — каркас HTML-документа

Файл: `src/pages/_document.tsx`.

```1:13:src/pages/_document.tsx
import { Head, Html, Main, NextScript } from "next/document";

export default function Document() {
  return (
    <Html lang="ru">
      <Head />
      <body className="antialiased">
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
```

**Простыми словами.** Это не страница и не React-состояние. Это оболочка `html`/`body`, в которую Next.js вставляет содержимое приложения (`Main`) и скрипты (`NextScript`).

**Синтаксис.** Именованный импорт `{ Html, Head, Main, NextScript }` — компоненты только для `_document`. Их нельзя использовать в обычной странице. Обычный `<Head>` из `next/head` (title, meta) живёт в страницах, например в `src/pages/index.tsx`.

**Зачем.** `lang="ru"` нужен скринридерам и браузеру. Сглаживание шрифтов (`antialiased`) задано на `body` один раз.

### 3.3. Страница с серверными пропсами

Файл: `src/pages/index.tsx`.

```10:18:src/pages/index.tsx
export const getServerSideProps: GetServerSideProps<HomeProps> = async () => {
  try {
    const { getPublicRestaurantProfile } =
      await import("@/server/services/restaurant-profile");
    return { props: { restaurant: await getPublicRestaurantProfile() } };
  } catch {
    return { props: { restaurant: null } };
  }
};
```

**Простыми словами.** Перед HTML сервер читает из PostgreSQL имя ресторана и часы работы. Браузер получает уже готовые пропсы. Форма слотов **не** грузится здесь: слоты зависят от выбранной даты и запрашиваются клиентом.

**Синтаксис.**

- `GetServerSideProps<HomeProps>` — дженерик: функция обязана вернуть `props` типа `HomeProps`.
- `await import(...)` — динамический импорт. Серверный модуль с Prisma подключается только на сервере. Если написать обычный `import` вверху файла страницы, бандлер может попытаться утащить Prisma в клиент.
- Пустой `catch { }` — ошибка БД не роняет всю страницу: гость увидит запасной UI «заявки недоступны».

Связь: `Home` передаёт `restaurant` в `<BookingForm restaurant={restaurant} />`. Если профиля нет, форма показывает ошибку, а не пустую сетку слотов.

### 3.4. API Route как тонкий HTTP-слой

Файл: `src/pages/api/availability.ts`.

```12:37:src/pages/api/availability.ts
export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<
    ApiSuccess<Awaited<ReturnType<typeof getAvailability>>> | ApiError
  >,
) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({
      success: false,
      error: { code: "METHOD_NOT_ALLOWED", message: "Метод не поддерживается" },
    });
  }
  // ... Zod safeParse → getAvailability → sendSuccess
}
```

**Простыми словами.** Это не React. Это функция Node.js: пришёл HTTP-запрос — нужно ответить JSON. Обработчик проверяет метод, валидирует query Zod-схемой, вызывает сервис, упаковывает ответ.

**Синтаксис.**

- `NextApiRequest` / `NextApiResponse` — типы входящего запроса и исходящего ответа.
- `Awaited<ReturnType<typeof getAvailability>>` — «тип того, что вернёт `getAvailability` после `await`». Не копируем интерфейс руками: если сервис изменит поля, тип ответа API обновится вместе с ним.
- `|` — union: ответ либо успех, либо ошибка.

Все публичные и админские handlers следуют одному шаблону. Создание брони: `src/pages/api/reservations.ts` (только POST). Логин: `src/pages/api/auth/login.ts`.

---

## 4. React-компоненты и как они связаны

В проекте мало «атомарных» компонентов. Почти весь UI — feature-модули плюс страницы.

```mermaid
flowchart LR
  Index["pages/index.tsx"] --> Booking["BookingForm"]
  Booking --> StepMarker
  Booking --> FieldError
  Booking --> ReviewRow

  LoginPage["pages/admin/login.tsx"] --> LoginForm
  Dash["pages/admin/index.tsx"] --> Shell["AdminShell"]
  ResPage["pages/admin/reservations.tsx"] --> Shell
  ResPage --> Row["ReservationTableRow"]
```

### 4.1. Страница собирает layout, feature держит сценарий

`index.tsx` рисует шапку, название ресторана, часы работы. Сама бронь — `BookingForm`. Так страница остаётся про маршрут и SEO (`<Head>`), а форма — про шаги и запросы.

Внутри `booking-form.tsx` живут маленькие функции-компоненты `StepMarker`, `FieldError`, `ReviewRow`. Они не вынесены в `src/components`, потому что нужны только этой форме.

### 4.2. Пропсы вниз, события вверх

Файл: `src/pages/admin/reservations.tsx`.

```287:300:src/pages/admin/reservations.tsx
              {reservations.map((reservation) => (
                <ReservationTableRow
                  key={reservation.id}
                  reservation={reservation}
                  timezone={timezone}
                  isPending={
                    statusMutation.isPending &&
                    statusMutation.variables?.id === reservation.id
                  }
                  onStatusChange={(status) => {
                    setNotice(null);
                    statusMutation.mutate({ id: reservation.id, status });
                  }}
                />
              ))}
```

**Простыми словами.** Строка таблицы не знает Axios. Она получает данные и колбэк `onStatusChange`. Родитель владеет мутацией TanStack Query и уведомлением.

**Синтаксис.**

- `key={reservation.id}` — React сверяет список по стабильному id, а не по индексу.
- `statusMutation.variables?.id` — optional chaining: если мутации ещё не было, `variables` равен `undefined`, выражение не падает.
- `(status) => { ... }` — стрелочная функция; `status` приходит из кнопки в строке.

`ReservationTableRow` объявлен в том же файле ниже `export default`. Для React это обычный компонент: имя с заглавной буквы, возвращает JSX. Он не экспортируется — снаружи страницы его не используют.

### 4.3. Оболочка админки через `children`

Файл: `src/features/admin/admin-shell.tsx`.

```8:12:src/features/admin/admin-shell.tsx
interface AdminShellProps {
  staffUser: AuthenticatedStaff;
  active: "dashboard" | "reservations";
  children: ReactNode;
}
```

**Простыми словами.** `AdminShell` — рамка: логотип, навигация, email, кнопка «Выйти». Содержимое страницы передаётся как `children`.

**Синтаксис.**

- `"dashboard" | "reservations"` — литеральный union. Нельзя передать `active="floor"`: TypeScript не даст. Пункт «План зала» нарочно не входит в этот тип — он ещё не страница.
- `ReactNode` — всё, что React умеет отрисовать: элементы, строки, `null`.

Связь с авторизацией: `staffUser` приходит из `getServerSideProps` через `requireAdminPage`, а не из `localStorage`.

### 4.4. Локальный стейт vs серверный стейт

В `BookingForm`:

- `useState` хранит **шаг мастера**, выбранный слот, черновик контакта, текст ошибки. Это UI-состояние: серверу оно не нужно, пока гость не нажал «Отправить».
- `useQuery` хранит **слоты**. Их источник — PostgreSQL через API.
- `useMutation` — **отправка заявки**.

Отдельного глобального store нет. Фильтры админки живут в URL (`router.query`), а не в React Context. Поэтому ссылка «Все бронирования» с датой с дашборда открывает тот же список.

---

## 5. Axios и TanStack Query

### 5.1. Один Axios-клиент на всё приложение

Файл: `src/lib/api-client.ts`.

```55:66:src/lib/api-client.ts
export const apiClient: AxiosInstance = axios.create({
  baseURL: "/api",
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(normalizeApiError(error)),
);
```

**Простыми словами.** Все запросы идут на тот же origin, путь начинается с `/api`. Cookie сессии отправляется автоматически (`withCredentials`). Ошибка Axios превращается в `ApiRequestError` с полями `status`, `code`, `message`.

**Синтаксис.**

- `axios.create({...})` — отдельный экземпляр, не глобальный `axios.get`.
- `interceptors.response.use(success, failure)` — если ответ успешный, вернуть как есть; если нет — `Promise.reject(...)`, чтобы `await` в сервисе упал единообразно.
- `unknown` — безопасный тип ошибки: сначала проверяем, потом читаем поля. Это лучше, чем `any`.

`normalizeApiError` понимает серверный конверт `{ success: false, error: { code, message } }` из `src/lib/api-response.ts`. UI может отличить 409 «стол заняли» от обрыва сети (`status === 0`).

### 5.2. Клиентский сервис не рисует UI

Файл: `src/services/reservations.ts`.

```36:49:src/services/reservations.ts
export async function fetchAvailability(
  query: AvailabilityQuery,
  signal?: AbortSignal,
): Promise<AvailabilityResult> {
  const response = await apiClient.get<ApiResponse<AvailabilityResult>>(
    "/availability",
    {
      params: query,
      signal,
    },
  );

  return unwrapResponse(response.data);
}
```

**Простыми словами.** Функция спрашивает `GET /api/availability?date=...&guests=...` и достаёт `data` из конверта. `signal` нужен TanStack Query: если пользователь сменил дату, предыдущий запрос отменяется.

**Синтаксис.**

- `query?: AbortSignal` — необязательный аргумент (`?`).
- `apiClient.get<ApiResponse<...>>` — дженерик Axios: `response.data` типизирован как наш конверт.
- `unwrapResponse` — если `success === false`, бросает `ApiRequestError`. Компоненту не нужно каждый раз писать `if (!data.success)`.

Аналоги: `src/services/auth.ts` (`loginStaff`, `logoutStaff`, `getCurrentStaff`), `src/services/admin.ts` (дашборд, список, PATCH статуса).

Замечание: `getCurrentStaff()` в клиентском `src/services/auth.ts` **ни одна страница не вызывает**. Текущего сотрудника страницы админки получают из SSR. Функция есть как HTTP-обёртка над `/api/auth/me` (этот endpoint используют тесты и можно использовать на клиенте позже).

### 5.3. Настройки QueryClient

Файл: `src/lib/query-client.ts`.

```3:12:src/lib/query-client.ts
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
```

**Простыми словами.** Данные считаются свежими 30 секунд (`30_000` — числовой разделитель тысяч в JS). Повтор при ошибке — один. Фокус окна не дёргает availability заново: для слотов это важнее, чем «всегда самый свежий список», плюс меньше шума в dev.

### 5.4. Query в форме бронирования

Файл: `src/features/reservations/booking-form.tsx`.

```184:194:src/features/reservations/booking-form.tsx
  const availabilityQuery = useQuery({
    queryKey: ["availability", date, guestCount],
    queryFn: ({ signal }) => {
      if (!availabilityParams.success) {
        throw new Error("Проверьте выбранную дату и количество гостей.");
      }

      return fetchAvailability(availabilityParams.data, signal);
    },
    enabled: canQueryAvailability,
  });
```

**Простыми словами.** Ключ кэша включает дату и число гостей. Смена гостей — это другой ключ и другой запрос. `enabled` выключает запрос, пока нет ресторана или дата невалидна.

**Синтаксис.** Объектный аргумент `useQuery({ queryKey, queryFn, enabled })` — Query v5. `queryFn` получает `{ signal }` от библиотеки.

Мутация отправки:

```201:209:src/features/reservations/booking-form.tsx
  const bookingMutation = useMutation<
    ReservationReceipt,
    unknown,
    CreateReservationRequest
  >({
    mutationFn: submitReservation,
    onSuccess: () => setSubmissionError(null),
    onError: (error) => setSubmissionError(getSubmissionError(error)),
  });
```

Дженерики `useMutation<TData, TError, TVariables>`: что вернётся, чем упадёт, что отправить. `mutate(request)` запускает POST.

После конфликта 409 форма вызывает `queryClient.invalidateQueries({ queryKey: ["availability", date, guestCount] })` — слоты перезапрашиваются, потому что стол уже мог занять другой гость.

В админке после смены статуса инвалидируются и `admin-reservations`, и `admin-dashboard`, чтобы карточки на обзоре не врали.

---

## 6. Путь данных: действие пользователя → PostgreSQL

Разберём главный гостевой сценарий: выбор слота и отправка заявки.

```mermaid
sequenceDiagram
  actor Guest as Гость
  participant Page as index.tsx SSR
  participant Form as BookingForm
  participant TQ as TanStack Query
  participant AX as apiClient
  participant API as /api/reservations
  participant Zod as createReservationSchema
  participant Svc as createReservation
  participant PG as PostgreSQL

  Guest->>Page: открывает /
  Page->>PG: getPublicRestaurantProfile
  PG-->>Page: name, часы, timezone
  Page-->>Form: props restaurant
  Guest->>Form: дата и гости
  Form->>TQ: useQuery availability
  TQ->>AX: GET /api/availability
  AX->>PG: слоты без пересечений
  Guest->>Form: слот, имя, телефон, Отправить
  Form->>AX: POST /api/reservations
  AX->>API: JSON body
  API->>Zod: safeParse
  Zod->>Svc: CreateReservationInput
  Svc->>PG: serializable transaction
  PG-->>Form: confirmationCode, PENDING
```

### 6.1. Шаг за шагом по файлам

1. **SSR профиля.** `src/pages/index.tsx` → `src/server/services/restaurant-profile.ts` → `prisma.restaurant.findFirst`. В клиент уходят только `name`, `openTime`, `closeTime`, `timezone`. Нет адресов: в модели Restaurant их нет, UI их не выдумывает.
2. **Слоты.** `useWatch` следит за полями даты и гостей. Zod `availabilityQuerySchema` приводит `guests` из строки к числу. `fetchAvailability` бьёт в `src/pages/api/availability.ts` → `getAvailability`.
3. **Контакты.** Та же Zod-схема, что на сервере (`reservationContactSchema`): имя, телефон, комментарий. Телефон нормализуется в E.164 (`libphonenumber-js`, регион по умолчанию `RU`).
4. **POST.** `submitReservation` → `src/pages/api/reservations.ts` → снова `createReservationSchema.safeParse` (серверу нельзя верить клиенту) → `createReservation`.
5. **Транзакция.** `src/server/services/reservations.ts`: активный ресторан, не прошлое, слот по графику, минимальный подходящий свободный стол, клиент по `normalizedPhone`, вставка `Reservation` со статусом `PENDING`.
6. **Ответ гостю.** Только id, код, интервал, гости, статус. Нет имени стола и чужих персональных данных.

### 6.2. Как слот связан с записью в БД

Гость выбирает локальное время `"18:30"` и дату `"2026-11-10"`. В таблице `Reservation` лежат UTC-поля `startsAt` и `endsAt` (`@db.Timestamptz`). Перевод делает `src/server/services/restaurant-time.ts` в таймзоне ресторана (в seed это `Europe/Moscow`). Длительность берётся из `Restaurant.defaultDurationMinutes` (в seed 120). Клиент `endsAt` не присылает.

Пересечение броней:

```53:59:src/server/services/availability.ts
export function intervalsOverlap(
  existing: Pick<ReservationWindow, "startsAt" | "endsAt">,
  requested: Pick<TimeWindow, "startsAt" | "endsAt">,
): boolean {
  return (
    existing.startsAt < requested.endsAt && existing.endsAt > requested.startsAt
  );
}
```

**Синтаксис.** `Pick<Type, "a" | "b">` — взять из типа только указанные поля. Смежные интервалы (конец одной брони = начало другой) **не** пересекаются: условие строгое `<` / `>`.

Блокируют стол только `PENDING` и `CONFIRMED`. `CANCELLED`, `COMPLETED`, `NO_SHOW` слот не занимают.

---

## 7. Серверные сервисы, Prisma и Zod

### 7.1. Prisma — модели, не SQL руками

Файл: `prisma/schema.prisma`.

```68:98:prisma/schema.prisma
model Customer {
  id             String        @id @default(uuid()) @db.Uuid
  name           String
  phone          String        @db.VarChar(32)
  normalizedPhone String       @db.VarChar(32)
  reservations   Reservation[]
  @@index([normalizedPhone])
}

model Reservation {
  status           ReservationStatus @default(PENDING)
  confirmationCode String            @unique @db.VarChar(32)
  tableId          String?           @db.Uuid
  customerId       String            @db.Uuid
  table            Table?            @relation(..., onDelete: SetNull)
  customer         Customer          @relation(..., onDelete: Restrict)
}
```

**Простыми словами.** Prisma описывает таблицы языком, похожим на TypeScript. `npx prisma generate` строит клиент в `src/generated/prisma`. Код пишет `prisma.reservation.create(...)`, адаптер `@prisma/adapter-pg` говорит с PostgreSQL.

**Синтаксис схемы Prisma (это не TypeScript):**

- `@id @default(uuid())` — первичный ключ UUID.
- `String?` — колонка может быть `NULL` (`tableId` опционален).
- `onDelete: Restrict` — нельзя удалить клиента, пока есть брони.
- `onDelete: SetNull` — удаление стола не уничтожает бронь, стол обнуляется.

Singleton клиента: `src/lib/prisma.ts` кладёт экземпляр на `globalThis` в development, чтобы hot reload Next.js не открывал новый пул соединений каждый раз. Фабрика: `src/lib/create-prisma-client.ts` (нужен `DATABASE_URL`, пул `max: 10`).

### 7.2. Zod — граница входа

Файл: `src/schemas/reservation.ts`.

```73:85:src/schemas/reservation.ts
export const availabilityQuerySchema = z
  .object({
    date: dateSchema,
    guests: z
      .string()
      .regex(/^[1-9]\d*$/, "Количество гостей должно быть положительным целым числом")
      .transform(Number)
      .pipe(guestCountSchema),
  })
  .strict();
```

**Простыми словами.** Query-параметры HTTP всегда строки. Схема проверяет формат и превращает `"2"` в число `2`. `.strict()` запрещает лишние поля.

**Синтаксис.**

- `z.object({...})` — описание формы объекта.
- `.transform(Number)` — после успешной строки получить number.
- `.pipe(guestCountSchema)` — прогнать уже число через следующую схему (`int`, `positive`).
- `export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>` — тип выводится из схемы, его не дублируют руками.

Телефон:

```41:57:src/schemas/reservation.ts
  .transform((customer, context) => {
    const parsedPhone = parsePhoneNumberFromString(customer.phone, "RU");
    if (!parsedPhone?.isValid()) {
      context.addIssue({ code: "custom", path: ["phone"], message: "..." });
      return z.NEVER;
    }
    return {
      name: customer.name,
      phone: customer.phone,
      normalizedPhone: parsedPhone.number,
    };
  });
```

`z.input` vs `z.infer`: на входе формы ещё нет `normalizedPhone`; после успешного parse он появляется. Поэтому в `BookingForm` форма типизирована как `useForm<ReservationContactInput, undefined, ReservationContact>`.

Тот же файл импортируют API и React. Это сознательно: правила «имя не короче 2 символов» не должны разъехаться.

### 7.3. Сервис бронирования: транзакция и повтор

Файл: `src/server/services/reservations.ts`.

Сервис выбирает **самый маленький стол**, который вмещает гостей (`orderBy: capacity asc`). Два гостя не займут стол на шесть, если есть двойка.

Создание обёрнуто в `Prisma.TransactionIsolationLevel.Serializable` и повторяется до 3 раз при ошибках сериализации/deadlock (`P2034`, `40001`, `40P01`) или коллизии уникального `confirmationCode`. После исчерпания попыток гость получает HTTP 409.

Код заявки: `TH-` + 16 hex-символов из `randomBytes(8)`.

### 7.4. Ошибки как данные, не как «просто throw new Error»

Файл: `src/server/services/errors.ts`.

```17:26:src/server/services/errors.ts
export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}
```

**Синтаксис.** `readonly code` в параметрах конструктора — сокращение TypeScript: поле создаётся и заполняется без `this.code = code`. `ServiceErrorCode` — union строковых литералов (`"BOOKING_CONFLICT" | "AUTH_REQUIRED" | ...`).

`sendServiceError` в `src/lib/api-response.ts` смотрит `instanceof ServiceError` и ставит нужный HTTP-статус. Незнакомая ошибка → 500 без внутреннего текста наружу, в лог пишется только `name`.

### 7.5. Админский сервис

Файл: `src/server/services/admin-reservations.ts`.

- `getAdminDashboard(date?)` — `groupBy` статусов за локальный день ресторана и до 8 ближайших `PENDING`/`CONFIRMED`.
- `listAdminReservations` — фильтры status/date/search (имя без учёта регистра или подстрока телефона).
- `updateAdminReservationStatus` — разрешённые переходы:

| Сейчас | Можно |
| --- | --- |
| PENDING | CONFIRMED, CANCELLED |
| CONFIRMED | COMPLETED, NO_SHOW, CANCELLED |
| остальные | нельзя |

Подтверждение дополнительно проверяет, что стол ещё активен и нет другой блокирующей брони на тот же интервал.

`satisfies Prisma.ReservationSelect` фиксирует объект выборки так, чтобы TypeScript сверил его со схемой Prisma и при этом сохранил узкий тип полей (не расширил до общего `ReservationSelect`).

---

## 8. Авторизация и граница клиент/сервер

### 8.1. Что считается секретом

| Можно в браузере | Только сервер |
| --- | --- |
| email сотрудника после входа (показывают в шапке) | `passwordHash` |
| публичное имя ресторана и часы | `SESSION_SECRET` |
| слоты без привязки к столам | Prisma, `DATABASE_URL` |
| confirmationCode своей заявки | bcrypt compare, iron-session |

Пароль в БД не хранится. Seed пишет bcrypt cost 12. Переменная `SEED_STAFF_PASSWORD` задаётся локально, в git её нет.

### 8.2. Логин

1. Страница `/admin/login` — `LoginForm` валидирует `loginSchema` (email в lowercase).
2. `loginStaff` → `POST /api/auth/login`.
3. Handler проверяет same-origin (`Origin`/`Referer` совпадает с `Host`). Иначе 403 `CSRF_REJECTED`.
4. Rate limit: 5 неуспехов на пару адрес+email и 20 на адрес за 15 минут. Ключи хешируются SHA-256, Map в памяти процесса.
5. `authenticateStaff` ищет `StaffUser` по email. Если пользователя нет, всё равно делается dummy `bcrypt.compare`, чтобы время ответа не выдавало «этот email не существует».
6. В cookie `tablehouse_staff_session` кладётся только `staffUserId`. Cookie: HttpOnly, SameSite=Lax, Path=/, TTL 8 часов, Secure в production.

Фрагмент сессии: `src/server/auth/session.ts`.

```16:36:src/server/auth/session.ts
function getSessionOptions() {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) {
    throw new Error("SESSION_SECRET must be configured with at least 32 characters.");
  }
  return {
    password,
    cookieName: "tablehouse_staff_session",
    ttl: SESSION_TTL_SECONDS,
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    },
  };
}
```

**Синтаксис.** `"lax" as const` — не общая `string`, а литерал `"lax"`, как требует тип cookie. Без `as const` TypeScript расширил бы тип до `string`.

Сессия **stateless**: logout удаляет cookie у браузера (`session.destroy()`), но украденную копию сервер не банит списком. Зато **каждый** защищённый запрос заново читает сотрудника из БД (`getStaffIdentityById`). Удалённый пользователь не пройдёт с старой cookie.

### 8.3. Guards

Файл: `src/server/auth/guards.ts`.

Страницы:

```44:57:src/server/auth/guards.ts
export async function requireAdminPage(
  context: GetServerSidePropsContext,
): Promise<AdminPageAccess> {
  const staffUser = await getCurrentStaffUser(context.req, context.res);

  if (staffUser) {
    return { authorized: true, staffUser };
  }

  return {
    authorized: false,
    destination: `/admin/login?returnTo=${encodeURIComponent(destination)}`,
  };
}
```

`AdminPageAccess` — дискриминированное объединение: либо `{ authorized: true, staffUser }`, либо `{ authorized: false, destination }`. После `if (!access.authorized)` TypeScript знает, что в ветке else есть `staffUser`.

`safeAdminRedirect` не пускает на чужой сайт (`//evil.com`) и не на `/admin/login` (петля). Разрешены только пути `/admin` и `/admin/...`.

API:

```66:95:src/server/auth/guards.ts
export function withAdminApiAuth(handler: AdminApiHandler): NextApiHandler {
  return async (request, response) => {
    // mutating методы — same-origin
    const staffUser = await getCurrentStaffUser(request, response);
    if (!staffUser) { /* 401 */ }
    return await handler(request, response, staffUser);
  };
}
```

Это **функция высшего порядка**: принимает handler и возвращает новый handler. Дашборд и список броней обёрнуты в неё, поэтому без cookie будет 401, даже если открыть URL API напрямую.

### 8.4. Почему Prisma не импортируют в клиентский компонент

`getPublicRestaurantProfile` вызывается из `getServerSideProps` через динамический import. `BookingForm` получает уже плоский объект профиля. Если бы форма импортировала `src/lib/prisma.ts`, сборка клиента попыталась бы включить драйвер PostgreSQL — это и небезопасно, и сломает бандл.

Правило проекта:

- `src/pages/*.tsx` (не `api`) могут на сервере вызывать `src/server/*` только внутри `getServerSideProps`.
- Компоненты вызывают только `src/services/*` и `src/schemas/*` (схемы без Node-API, кроме того что Zod/libphonenumber умеют в браузере).

`libphonenumber-js` используется и в браузере (форма), и на сервере (повторная валидация). Это исключение: библиотека изоморфна.

---

## 9. Реальные сценарии работы

Ниже только то, что можно пройти в текущем коде.

### 9.1. Гость оставляет заявку

1. Открывает `http://localhost:3000`.
2. Видит название из БД (seed: `Tablehouse Demo`) и часы `10:00–23:00`.
3. Дата по умолчанию — «сегодня» в `restaurant.timezone`, не в таймзоне ноутбука (`Temporal.Now.plainDateISO(timezone)`).
4. Меняет гостей — слоты перезапрашиваются.
5. Если слотов нет — текст «На эту дату свободного времени нет», не пустая сетка без пояснения.
6. Контакты: невалидный телефон не пускает на сводку.
7. На сводке показывается `normalizedPhone`.
8. Успех: код `TH-...`, статус «Ожидает подтверждения».
9. Сеть пропала (`status === 0`) — отдельное сообщение. 409 — возврат к слотам и invalidate.

### 9.2. Два гостя в один слот

Сервер не доверяет списку слотов на экране. В транзакции стол выбирается заново. Интеграционный тест `src/server/services/reservations.integration.test.ts` (нужен `TEST_DATABASE_URL` на базу ровно `tablehouse_test`) описывает гонку: один создаёт бронь, второй получает `BOOKING_CONFLICT`.

### 9.3. Сотрудник входит и ведёт заявки

1. `/admin` без cookie → редирект на `/admin/login?returnTo=...`.
2. Уже вошедший на `/admin/login` → редирект на безопасный `returnTo`.
3. Неверный пароль — 401, одинаковый текст для неизвестного email.
4. Слишком много попыток — 429 и заголовок `Retry-After`.
5. `/admin` — карточки Всего / Ожидают / Подтверждены / Отменены (метрика «Отменены» берёт `CANCELLED`; `NO_SHOW` и `COMPLETED` входят в «Всего», отдельных карточек для них на обзоре нет).
6. Дата обзора пишется в query `?date=`, `router.push(..., { shallow: true })` — без полного SSR.
7. `/admin/reservations` — фильтры status/date/search в URL.
8. Кнопки действий зависят от статуса; для `COMPLETED` — «Нет доступных действий».
9. «Выйти» — `POST /api/auth/logout`, `queryClient.clear()`, переход на логин.

### 9.4. Что сотрудник **не** может в текущем UI

- Нарисовать зал и пересадить бронь на другой стол.
- Создать зону или стол.
- Посмотреть график загрузки Recharts.
- Зарегистрировать второго сотрудника через интерфейс (только seed / прямая работа с БД вне приложения).

---

## 10. Понятия, упражнения, вопросы собеседования Junior Frontend

### 10.1. Словарь по этому репозиторию

| Понятие | Смысл здесь |
| --- | --- |
| Pages Router | Маршруты из файлов `src/pages` |
| `getServerSideProps` | Сервер готовит пропсы на каждый запрос |
| API Route | HTTP handler рядом со страницами |
| CSR / SSR | Слоты грузит браузер; имя ресторана — сервер |
| Server state | Данные с сервера, кэш Query |
| UI state | Шаг мастера, выбранный слот |
| Envelope | `{ success, data }` / `{ success, error }` |
| httpOnly cookie | JavaScript страницы не читает сессию |
| CSRF / same-origin | Изменяющий POST/PATCH только со своего origin |
| Zod schema | И валидация, и источник TypeScript-типа |
| Prisma Client | Типизированный доступ к таблицам |
| Serializable transaction | Изоляция, чтобы две брони не взяли один стол |
| Discriminated union | `success: true` vs `success: false` |
| Feature folder | UI одного сценария, не «общие кнопки» |

### 10.2. Упражнения (без изменения прод-кода: форк / песочница)

1. Нарисуйте на бумаге путь клика «Отправить заявку» по файлам. Сверьте с разделом 6.
2. Объясните, почему `BookingForm` не вызывает `prisma` напрямую.
3. Найдите все места, где один и тот же `createReservationSchema` используется на клиенте и сервере.
4. Добавьте в уме поле «этаж» в форму. Перечислите файлы: schema Zod, API, Prisma, UI. Это проверка понимания слоёв.
5. Прочитайте `normalizeApiError` и напишите, какой `kind` покажет форма при 409, 400, обрыве сети и 500.
6. Сравните `LoginForm` и `BookingForm`: где `useMutation`, где редирект, где локальный `useState` шага.
7. Найдите, почему пункт «План зала» нельзя открыть, хотя он виден.
8. Откройте `ReservationStatus` в `src/types/reservation.ts` и enum в Prisma. Зачем дублирование? (Клиентский бандл не должен импортировать generated Prisma ради пяти строк.)

### 10.3. Типичные вопросы собеседования и ответы «на примере Tablehouse»

**Чем Props отличаются от State?**  
`restaurant` на главной — проп из SSR. `step` в форме — state. Проп приходит снаружи, state форма меняет сама.

**Зачем ключ в списке?**  
Слоты: `key={time}`. Строки броней: `key={reservation.id}`. При обновлении списка React сопоставляет элементы.

**Что такое контролируемое поле?**  
React Hook Form через `{...visitForm.register("date")}` подписывает input на своё состояние. Значение живёт в RHF, не в необработанном DOM как единственный источник.

**Зачем TypeScript, если есть Zod?**  
TypeScript ловит ошибки на сборке (`staffUser.email`). Zod ловит плохой JSON в рантайме (гость подделал `guestCount: -1`). Они дополняют друг друга: `z.infer` связывает их.

**Чем GET отличается от POST/PATCH?**  
Слоты и дашборд — GET, без смены данных, rate-limit CSRF на GET в `withAdminApiAuth` не ставит same-origin. Создание брони — POST. Смена статуса — PATCH. Handler отвечает 405, если метод чужой.

**Почему не localStorage для логина?**  
Токен в localStorage читает любой XSS-скрипт. Cookie HttpOnly недоступна `document.cookie`. Проект следует этому в `iron-session`.

**Что такое замыкание?**  
`onStatusChange={(status) => statusMutation.mutate({ id: reservation.id, status })}` замыкает `reservation.id` текущей строки.

**Зачем `enabled: router.isReady` в списке броней?**  
На первом клиентском рендере `router.query` может быть пустым. Запрос без фильтров ушёл бы раньше, чем Next.js разберёт URL.

**Что такое shallow routing?**  
`router.push(..., { shallow: true })` меняет query без повторного `getServerSideProps`. Сессия уже проверена, незачем снова ходить в БД за `staffUser`.

**Как отменить устаревший запрос?**  
`fetchAvailability(..., signal)` + Axios `signal`. Query отменяет fetch при смене ключа.

**В чём риск показать гостю `tableId`?**  
Публичный API специально отдаёт только `{ time }`. Иначе проще парсить зал и держать чужие брони.

---

## Схемы: слои и ответственность

```mermaid
flowchart TB
  subgraph ui [UI слой]
    P["pages/*.tsx"]
    F["features/*"]
  end

  subgraph client [Клиентский слой данных]
    Q["query-client + useQuery"]
    CS["src/services"]
    AC["api-client Axios"]
    SCH["src/schemas Zod"]
  end

  subgraph http [HTTP слой]
    AR["pages/api/*"]
    G["withAdminApiAuth / requireAdminPage"]
  end

  subgraph domain [Домен]
    SS["server/services"]
    TM["restaurant-time"]
    ER["ServiceError"]
  end

  subgraph data [Данные]
    PR["prisma singleton"]
    DB[(PostgreSQL)]
  end

  P --> F
  F --> Q
  F --> SCH
  Q --> CS
  CS --> AC
  AC --> AR
  AR --> SCH
  AR --> G
  AR --> SS
  SS --> TM
  SS --> ER
  SS --> PR
  PR --> DB
```

Конверт ответа (и клиент, и сервер):

```text
успех:  { "success": true,  "data": { ... } }
ошибка: { "success": false, "error": { "code": "BOOKING_CONFLICT", "message": "...", "details?": ... } }
```

Типы: `src/types/api.ts` (клиент) и `src/lib/api-response.ts` (сервер). Это два файла с одной идеей: фронтенд не импортирует модуль, который тянет `NextApiResponse`.

---

## Разбор частого синтаксиса TypeScript на живых строках

### Union и сужение

`ApiResponse<T> = ApiSuccess<T> | ApiFailure`. Проверка `response.success` сужает тип: в true-ветке есть `data`, в false — `error`.

### `as const` для объекта статусов

```1:10:src/types/reservation.ts
export const ReservationStatus = {
  PENDING: "PENDING",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
  COMPLETED: "COMPLETED",
  NO_SHOW: "NO_SHOW",
} as const;

export type ReservationStatus =
  (typeof ReservationStatus)[keyof typeof ReservationStatus];
```

Без `as const` значения стали бы `string`. С `as const` значения — литералы. Тип `ReservationStatus` — объединение этих пяти строк. Так клиент не зависит от enum Prisma.

### Optional и значения по умолчанию

`database: ReservationDatabase = prisma` — dependency injection для тестов: можно подставить фейк, в проде используется настоящий клиент.

### Шаблонные строки URL

`` `/admin/reservations/${encodeURIComponent(reservationId)}/status` `` — id из БД кодируется, чтобы UUID безопасно встал в путь.

### `void` перед промисом

`void router.push(...)` / `void dashboard.refetch()` — явное «промис намеренно не await». Иначе ESLint ругается на floating promise.

### `noValidate` на форме

HTML5-валидация браузера выключена, чтобы сообщения шли из Zod/RHF на русском, а не нативные «Please fill out this field».

---

## Стили: достаточно знать для навигации

Файл: `src/styles/globals.css`. Tailwind v4: `@import "tailwindcss"` и `@theme inline` с цветами продукта. Утилиты в JSX (`min-h-screen`, `grid-cols-2`) смешаны с семантическими классами (`.button-primary`, `.booking-panel`, `.status-pending`). Шрифты задаются CSS-переменными из `_app.tsx`.

Это не отдельный UI-kit: общей папки `components/Button.tsx` нет.

---

## Что изучено и что осталось за кадром

### Изученные файлы (исходники и конфигурация продукта)

- `README.md`, `PROJECT_NOTES.md`, `package.json`, `tsconfig.json`, `next.config.ts`, `prisma.config.ts`, `prisma.test.config.ts`
- `prisma/schema.prisma`, `prisma/seed.ts`, список миграций (без построчного разбора SQL)
- `src/pages/_app.tsx`, `_document.tsx`, `index.tsx`
- `src/pages/admin/login.tsx`, `index.tsx`, `reservations.tsx`
- `src/pages/api/availability.ts`, `reservations.ts`
- `src/pages/api/auth/login.ts`, `logout.ts`, `me.ts`
- `src/pages/api/admin/dashboard.ts`, `reservations/index.ts`, `reservations/[id]/status.ts`
- `src/features/reservations/booking-form.tsx`
- `src/features/auth/login-form.tsx`
- `src/features/admin/admin-shell.tsx`
- `src/services/reservations.ts`, `auth.ts`, `admin.ts`
- `src/lib/api-client.ts`, `query-client.ts`, `api-response.ts`, `prisma.ts`, `create-prisma-client.ts`
- `src/schemas/reservation.ts`, `auth.ts`, `admin.ts`
- `src/types/api.ts`, `reservation.ts`
- `src/server/services/reservations.ts`, `availability.ts`, `admin-reservations.ts`, `auth.ts`, `restaurant-profile.ts`, `restaurant-time.ts`, `errors.ts`
- `src/server/auth/session.ts`, `guards.ts`, `same-origin.ts`, `login-rate-limit.ts`
- `src/styles/globals.css` (классы продукта)

Тесты **просматривались как карта покрытия**, без пересказа каждого `expect`: `booking-form.test.tsx`, `login-form.test.tsx`, `tests/*.test.ts`, `*.test.ts` рядом с сервисами.

### За пределами этого анализа

- Содержимое `src/generated/prisma/` (генерат) и `node_modules/`, включая внутренности Next.js 16.
- Построчный SQL миграций `prisma/migrations/*/migration.sql`.
- Полный текст `prisma/seed.ts` после создания зон/столов (логика upsert броней по `confirmationCode` опущена).
- Настройка ESLint (`eslint.config.mjs`) и Vitest (`vitest.config.mts`, `tests/setup.ts`) как учебных тем.
- Поведение production (`next start`, `db:deploy`) на реальном хостинге.
- Нереализованные продукты: план зала, CRUD столов/зон, графики Recharts, регистрация сотрудников, письма гостям, общее хранилище rate-limit.
- Сравнение с App Router / Server Actions — в этом репозитории их нет.
- Дизайн-система «пиксель в пиксель» и доступность сверх того, что видно в разметке (`aria-*`, `role="alert"`).

Если понадобится **часть 2**, логичный фокус: тесты как спецификация сценариев, часовые пояса Temporal/DST, и как читать интеграционный конфликт двух броней.
