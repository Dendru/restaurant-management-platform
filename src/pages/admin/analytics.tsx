import { useQuery } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import { useState } from "react";
import { AdminShell } from "@/features/admin/admin-shell";
import { rolesForPermission } from "@/lib/staff-roles";
import {
  ANALYTICS_RANGE_PRESETS,
  type AnalyticsRangePreset,
} from "@/schemas/admin";
import { fetchAdminAnalytics } from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import { ApiRequestError } from "@/types/api";

interface AdminAnalyticsPageProps {
  staffUser: AuthenticatedStaff;
}

/**
 * Recharts measures the container on the client, so the chart bundle is loaded
 * only in the browser. The rest of the page still renders and reports loading
 * and error states on the server-rendered markup.
 */
const AnalyticsCharts = dynamic(
  () =>
    import("@/features/admin/analytics-charts").then(
      (module) => module.AnalyticsCharts,
    ),
  {
    ssr: false,
    loading: () => (
      <div
        className="h-64 animate-pulse border border-border bg-white"
        aria-hidden="true"
      />
    ),
  },
);

const PRESET_LABELS: Record<AnalyticsRangePreset, string> = {
  "7d": "7 дней",
  "30d": "30 дней",
  "90d": "90 дней",
};

const MAX_CUSTOM_RANGE_DAYS = 366;

const numberFormat = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 1,
});

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function readQueryParam(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isPreset(value: string | null): value is AnalyticsRangePreset {
  return (
    value !== null &&
    (ANALYTICS_RANGE_PRESETS as readonly string[]).includes(value)
  );
}

export const getServerSideProps: GetServerSideProps<
  AdminAnalyticsPageProps
> = async (context) => {
  const access = await requireAdminPage(
    context,
    rolesForPermission("analytics"),
  );

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

function KpiCard({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <article className="metric-panel">
      <p className="text-sm text-secondary">{label}</p>
      <p
        className={`mt-3 font-serif text-4xl tabular-nums ${
          accent ? "text-primary" : "text-foreground"
        }`}
      >
        {value}
      </p>
      {hint && (
        <p className="mt-1 text-[11px] leading-tight text-secondary">{hint}</p>
      )}
    </article>
  );
}

function PeriodControls({
  dataFrom,
  dataTo,
  isCustom,
  preset,
  isFetching,
  onSelectPreset,
  onApply,
}: {
  dataFrom?: string;
  dataTo?: string;
  isCustom: boolean;
  preset: AnalyticsRangePreset;
  isFetching: boolean;
  onSelectPreset: (preset: AnalyticsRangePreset) => void;
  onApply: (from: string, to: string) => void;
}) {
  // The parent remounts this component with a new key whenever the resolved
  // period changes, so the inputs always start from the server dates without
  // an effect synchronising state.
  const [draftFrom, setDraftFrom] = useState(dataFrom ?? "");
  const [draftTo, setDraftTo] = useState(dataTo ?? "");
  const [rangeError, setRangeError] = useState<string | null>(null);

  function apply() {
    if (!draftFrom || !draftTo) {
      setRangeError("Укажите обе даты периода.");
      return;
    }

    if (draftFrom > draftTo) {
      setRangeError("Дата начала не может быть позже даты окончания.");
      return;
    }

    const days =
      Math.round(
        (Date.parse(`${draftTo}T00:00:00.000Z`) -
          Date.parse(`${draftFrom}T00:00:00.000Z`)) /
          86_400_000,
      ) + 1;

    if (days > MAX_CUSTOM_RANGE_DAYS) {
      setRangeError(
        `Диапазон не может превышать ${MAX_CUSTOM_RANGE_DAYS} дней.`,
      );
      return;
    }

    setRangeError(null);
    onApply(draftFrom, draftTo);
  }

  return (
    <section
      className="mt-6 border border-border bg-white p-4"
      aria-label="Период аналитики"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-secondary">
          Период
        </span>
        {ANALYTICS_RANGE_PRESETS.map((option) => {
          const selected = !isCustom && preset === option;
          return (
            <button
              key={option}
              type="button"
              className={`slot-button min-h-9 px-3 py-1.5 text-xs ${
                selected ? "slot-button-selected" : ""
              }`}
              aria-pressed={selected}
              onClick={() => {
                setRangeError(null);
                onSelectPreset(option);
              }}
            >
              {PRESET_LABELS[option]}
            </button>
          );
        })}
        {isCustom && (
          <span className="status-label status-confirmed">Свой диапазон</span>
        )}
        {isFetching && (
          <span className="ml-auto text-xs text-secondary" role="status">
            Обновляем…
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="w-full sm:w-44">
          <span className="field-label">С</span>
          <input
            className="field-control"
            type="date"
            value={draftFrom}
            max={draftTo || undefined}
            onChange={(event) => {
              setDraftFrom(event.currentTarget.value);
              setRangeError(null);
            }}
          />
        </label>
        <label className="w-full sm:w-44">
          <span className="field-label">По</span>
          <input
            className="field-control"
            type="date"
            value={draftTo}
            min={draftFrom || undefined}
            onChange={(event) => {
              setDraftTo(event.currentTarget.value);
              setRangeError(null);
            }}
          />
        </label>
        <button
          type="button"
          className="button-secondary min-h-[2.875rem] px-3 text-xs"
          onClick={apply}
          disabled={!draftFrom || !draftTo}
        >
          Применить
        </button>
        <p className="max-w-md text-xs text-secondary">
          Максимум {MAX_CUSTOM_RANGE_DAYS} дней. Даты — календарные дни
          ресторана, а не браузера.
        </p>
      </div>

      {rangeError && (
        <p
          className="mt-3 border-l-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-800"
          role="alert"
        >
          {rangeError}
        </p>
      )}
    </section>
  );
}

export default function AdminAnalyticsPage({
  staffUser,
}: AdminAnalyticsPageProps) {
  const router = useRouter();
  const rangeParam = readQueryParam(router.query.range);
  const fromParam = readQueryParam(router.query.from);
  const toParam = readQueryParam(router.query.to);
  const isCustom = Boolean(fromParam && toParam);
  const preset: AnalyticsRangePreset = isPreset(rangeParam)
    ? rangeParam
    : "7d";

  const analytics = useQuery({
    queryKey: [
      "admin-analytics",
      isCustom ? "custom" : preset,
      fromParam ?? "",
      toParam ?? "",
    ],
    queryFn: () =>
      fetchAdminAnalytics(
        isCustom && fromParam && toParam
          ? { from: fromParam, to: toParam }
          : { range: preset },
      ),
    // Keep the previous period visible while the new one is loading so the
    // layout does not jump between periods.
    placeholderData: (previous) => previous,
  });

  const data = analytics.data;

  function selectPreset(next: AnalyticsRangePreset) {
    void router.push(
      {
        pathname: router.pathname,
        query: next === "7d" ? {} : { range: next },
      },
      undefined,
      { shallow: true },
    );
  }

  function applyCustomRange(from: string, to: string) {
    void router.push(
      {
        pathname: router.pathname,
        query: { from, to },
      },
      undefined,
      { shallow: true },
    );
  }

  const errorMessage =
    analytics.error instanceof ApiRequestError
      ? analytics.error.message
      : "Не удалось загрузить аналитику. Попробуйте ещё раз.";

  return (
    <AdminShell staffUser={staffUser} active="analytics">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow">Tablehouse · Панель команды</p>
          <h1 className="mt-2 font-serif text-4xl">Аналитика</h1>
          <p className="mt-2 max-w-3xl text-sm text-secondary">
            Только фактические данные бронирований. Показатели считаются по
            дате визита в часовом поясе ресторана
            {data ? ` (${data.timezone})` : ""}. Финансовых показателей нет:
            в системе не хранятся суммы заказов и оплаты.
          </p>
        </div>
      </div>

      <PeriodControls
        key={`${data?.from ?? "empty"}:${data?.to ?? "empty"}`}
        dataFrom={data?.from}
        dataTo={data?.to}
        isCustom={isCustom}
        preset={preset}
        isFetching={analytics.isFetching}
        onSelectPreset={selectPreset}
        onApply={applyCustomRange}
      />

      {analytics.isPending && (
        <div className="mt-6" role="status">
          <p className="text-sm text-secondary">Загружаем аналитику…</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="h-28 animate-pulse border border-border bg-white"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      )}

      {analytics.isError && (
        <div
          className="mt-6 border border-red-200 bg-red-50 p-5 text-sm text-red-800"
          role="alert"
        >
          <p>{errorMessage}</p>
          <button
            type="button"
            className="mt-2 font-semibold underline"
            onClick={() => void analytics.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-secondary">
            <span>
              {formatDate(data.from)} — {formatDate(data.to)}
            </span>
            <span>{data.days} дн.</span>
            <span>Часовой пояс: {data.timezone}</span>
          </div>

          <section
            className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
            aria-label="Ключевые показатели"
          >
            <KpiCard
              label="Бронирования"
              value={numberFormat.format(data.totals.bookings)}
              hint="по дате визита"
              accent
            />
            <KpiCard
              label="Подтверждены"
              value={numberFormat.format(data.statusCounts.CONFIRMED)}
              hint={`${percentage(data.statusCounts.CONFIRMED, data.totals.bookings)} от всех`}
            />
            <KpiCard
              label="Ожидают"
              value={numberFormat.format(data.statusCounts.PENDING)}
              hint="активные hold-брони"
            />
            <KpiCard
              label="Отменены"
              value={numberFormat.format(data.statusCounts.CANCELLED)}
              hint={`${numberFormat.format(data.totals.cancelRate)}% от всех`}
            />
            <KpiCard
              label="Среднее гостей"
              value={numberFormat.format(data.totals.averageGuests)}
              hint={`на ${numberFormat.format(data.totals.expectedBookings)} действующих броней`}
            />
            <KpiCard
              label="Неявки"
              value={numberFormat.format(data.statusCounts.NO_SHOW)}
              hint={`${numberFormat.format(data.totals.noShowRate)}% от всех`}
            />
          </section>

          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-secondary">
            <span>
              Создано за период (по дате создания):{" "}
              <strong className="text-foreground">
                {numberFormat.format(data.totals.created)}
              </strong>
              . Это не то же самое, что визиты: гость может забронировать
              заранее.
            </span>
            <span>
              Ожидаемые и состоявшиеся гости:{" "}
              <strong className="text-foreground">
                {numberFormat.format(data.totals.guests)}
              </strong>{" "}
              по подтверждённым, завершённым и активным ожидающим броням.
            </span>
          </div>

          {data.totals.bookings === 0 ? (
            <div className="mt-6 border border-border bg-white p-8 text-center">
              <p className="font-serif text-xl">
                За выбранный период бронирований нет
              </p>
              <p className="mx-auto mt-2 max-w-xl text-sm text-secondary">
                Все показатели равны нулю. Выберите другой период или более
                широкий диапазон дат — данные появятся, как только в нём будут
                визиты.
              </p>
            </div>
          ) : (
            <div className="mt-6">
              <AnalyticsCharts data={data} />
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}

function percentage(part: number, total: number): string {
  if (total === 0) return "0%";
  return `${numberFormat.format(Math.round((part / total) * 1000) / 10)}%`;
}
