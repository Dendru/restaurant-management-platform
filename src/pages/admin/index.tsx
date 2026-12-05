import { useQuery } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { AdminShell } from "@/features/admin/admin-shell";
import { reservationStatusLabels } from "@/features/admin/reservation-status";
import { fetchAdminDashboard } from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import { ReservationStatus } from "@/types/reservation";

interface AdminHomeProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<AdminHomeProps> = async (
  context,
) => {
  const access = await requireAdminPage(context);

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

function formatTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00.000Z`));
}

const metrics = [
  { key: "total", label: "Всего" },
  { key: ReservationStatus.PENDING, label: "Ожидают" },
  { key: ReservationStatus.CONFIRMED, label: "Подтверждены" },
  { key: ReservationStatus.CANCELLED, label: "Отменены" },
] as const;

export default function AdminHomePage({ staffUser }: AdminHomeProps) {
  const router = useRouter();
  const dateParam =
    typeof router.query.date === "string" ? router.query.date : undefined;
  const dashboard = useQuery({
    queryKey: ["admin-dashboard", dateParam ?? "today"],
    queryFn: () => fetchAdminDashboard(dateParam),
  });
  const data = dashboard.data;

  function changeDate(date: string) {
    const query = { ...router.query };
    if (date) query.date = date;
    else delete query.date;
    void router.push({ pathname: router.pathname, query }, undefined, {
      shallow: true,
    });
  }

  return (
    <AdminShell staffUser={staffUser} active="dashboard">
      {router.query.forbidden === "1" && (
        <p className="notice notice-warning mb-5" role="alert">
          Недостаточно прав для запрошенного раздела. Открыт обзор.
        </p>
      )}
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow">Tablehouse · Панель команды</p>
          <h1 className="mt-2 font-heading text-3xl text-foreground sm:text-4xl">
            Обзор
          </h1>
          {data && (
            <p className="mt-2 text-sm capitalize text-secondary">
              {formatDate(data.date)}
            </p>
          )}
        </div>
        <label className="w-full sm:w-56">
          <span className="field-label">Дата обзора</span>
          <input
            className="field-control"
            type="date"
            value={dateParam ?? data?.date ?? ""}
            onChange={(event) => changeDate(event.currentTarget.value)}
          />
        </label>
      </div>

      {dashboard.isPending && (
        <div className="mt-8" role="status">
          <p className="text-sm text-secondary">Загружаем данные…</p>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="h-[7.5rem] animate-pulse rounded-lg border border-border bg-white"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      )}
      {dashboard.isError && (
        <div className="notice notice-error mt-8" role="alert">
          <p>Не удалось загрузить обзор бронирований.</p>
          <button
            className="mt-2 font-semibold underline underline-offset-4"
            onClick={() => void dashboard.refetch()}
            type="button"
          >
            Повторить
          </button>
        </div>
      )}

      {data && (
        <>
          <section
            className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4"
            aria-label="Бронирования за дату"
          >
            {metrics.map((metric, index) => {
              const value =
                metric.key === "total"
                  ? data.totalBookings
                  : data.statusCounts[metric.key];
              return (
                <article key={metric.key} className="metric-panel">
                  <p className="text-sm text-secondary">{metric.label}</p>
                  <p
                    className={`mt-3 font-heading text-4xl tabular-nums ${index === 1 ? "text-primary-deep" : "text-foreground"}`}
                  >
                    {value}
                  </p>
                </article>
              );
            })}
          </section>

          <section
            className="panel mt-8 overflow-hidden"
            aria-labelledby="upcoming-title"
          >
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
              <div>
                <p className="eyebrow">Текущая дата</p>
                <h2
                  id="upcoming-title"
                  className="mt-1 font-heading text-2xl"
                >
                  Ближайшие бронирования
                </h2>
              </div>
              <Link
                href={`/admin/reservations?date=${encodeURIComponent(data.date)}`}
                className="text-sm font-semibold text-primary-deep underline decoration-primary decoration-2 underline-offset-4 hover:text-foreground"
              >
                Все бронирования
              </Link>
            </div>

            {data.upcoming.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-secondary sm:px-6">
                На выбранную дату ближайших бронирований нет.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {data.upcoming.map((reservation) => (
                  <Link
                    key={reservation.id}
                    href={`/admin/reservations?date=${encodeURIComponent(data.date)}`}
                    className="grid grid-cols-[3.75rem_1fr_auto] items-center gap-3 px-5 py-4 transition-colors hover:bg-[#fbfaf7] sm:grid-cols-[5.5rem_1fr_8rem_auto] sm:gap-5 sm:px-6"
                  >
                    <span className="font-mono text-base font-semibold tabular-nums text-foreground sm:text-lg">
                      {formatTime(reservation.startsAt, data.timezone)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-foreground">
                        {reservation.customer.name}
                      </span>
                      <span className="mt-1 block text-xs text-secondary">
                        {reservation.guestCount} гостей
                      </span>
                    </span>
                    <span className="hidden text-sm text-secondary sm:block">
                      {reservation.table?.name ?? "Без стола"}
                    </span>
                    <span
                      className={`status-label status-${reservation.status.toLowerCase()}`}
                    >
                      {reservationStatusLabels[reservation.status]}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </AdminShell>
  );
}
