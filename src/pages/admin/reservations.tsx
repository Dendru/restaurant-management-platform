import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import { AdminShell } from "@/features/admin/admin-shell";
import {
  availableReservationActions,
  formatReservationDateTime,
  reservationActionConfirmation,
  reservationStatusLabels,
  reservationStatusOptions,
  type ActionStatus,
} from "@/features/admin/reservation-status";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ReservationStatus } from "@/types/reservation";
import { adminReservationsQuerySchema } from "@/schemas/admin";
import {
  fetchAdminReservations,
  updateAdminReservationStatus,
} from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import type { AdminReservationRow } from "@/server/services/admin-reservations";
import { ApiRequestError } from "@/types/api";

interface AdminReservationsPageProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<
  AdminReservationsPageProps
> = async (context) => {
  const access = await requireAdminPage(context);

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

const searchFormSchema = z.object({ search: z.string().trim().max(100) });
type SearchFormValues = z.infer<typeof searchFormSchema>;

function statusError(error: unknown): string {
  if (error instanceof ApiRequestError && error.status === 409) {
    return error.message;
  }
  if (error instanceof ApiRequestError && error.status === 401) {
    return "Сеанс завершён. Войдите снова.";
  }
  return "Не удалось изменить бронирование. Попробуйте ещё раз.";
}

export default function AdminReservationsPage({
  staffUser,
}: AdminReservationsPageProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const statusValue =
    typeof router.query.status === "string" ? router.query.status : "";
  const dateValue =
    typeof router.query.date === "string" ? router.query.date : "";
  const searchValue =
    typeof router.query.search === "string" ? router.query.search : "";
  const parsedFilters = adminReservationsQuerySchema.safeParse({
    ...(statusValue ? { status: statusValue } : {}),
    ...(dateValue ? { date: dateValue } : {}),
    ...(searchValue ? { search: searchValue } : {}),
  });
  const filters = parsedFilters.success ? parsedFilters.data : {};
  const [notice, setNotice] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const searchForm = useForm<SearchFormValues>({
    resolver: zodResolver(searchFormSchema),
    defaultValues: { search: searchValue },
  });

  const reservationsQuery = useQuery({
    queryKey: ["admin-reservations", statusValue, dateValue, searchValue],
    queryFn: () => fetchAdminReservations(filters),
    enabled: router.isReady,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ActionStatus }) =>
      updateAdminReservationStatus(id, { status }),
    onSuccess: async (reservation) => {
      setNotice({
        kind: "success",
        message: `Статус изменён: ${reservationStatusLabels[reservation.status]}.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-floor"] }),
      ]);
    },
    onError: (error) =>
      setNotice({ kind: "error", message: statusError(error) }),
  });

  async function setUrlFilters(patch: Record<string, string>) {
    const query: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(router.query)) {
      if (typeof value === "string" || Array.isArray(value)) query[key] = value;
    }
    for (const [key, value] of Object.entries(patch)) {
      if (value) query[key] = value;
      else delete query[key];
    }
    await router.push({ pathname: router.pathname, query }, undefined, {
      shallow: true,
    });
  }

  const submitSearch = searchForm.handleSubmit(async ({ search }) => {
    await setUrlFilters({ search });
  });

  const reservations = reservationsQuery.data?.reservations ?? [];
  const timezone = reservationsQuery.data?.timezone ?? "UTC";
  const readOnly = staffUser.isDemo;

  return (
    <AdminShell staffUser={staffUser} active="reservations">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow">Tablehouse · Панель команды</p>
          <h1 className="mt-2 font-heading text-3xl text-foreground sm:text-4xl">
            Бронирования
          </h1>
          <p className="mt-2 text-sm text-secondary">
            {reservationsQuery.data
              ? `${reservations.length} записей`
              : "Список гостей и статусов"}
          </p>
        </div>
      </div>

      <section
        className="panel mt-6 p-4 sm:p-5"
        aria-label="Фильтры бронирований"
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_2fr]">
          <label>
            <span className="field-label">Статус</span>
            <select
              className="field-control"
              value={
                reservationStatusOptions.some(({ value }) => value === statusValue)
                  ? statusValue
                  : ""
              }
              onChange={(event) =>
                void setUrlFilters({ status: event.currentTarget.value })
              }
            >
              {reservationStatusOptions.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="field-label">Дата</span>
            <input
              className="field-control"
              type="date"
              value={dateValue}
              onChange={(event) =>
                void setUrlFilters({ date: event.currentTarget.value })
              }
            />
          </label>
          <form onSubmit={submitSearch}>
            <label className="field-label" htmlFor="reservation-search">
              Имя или телефон
            </label>
            <div className="flex gap-2">
              <input
                id="reservation-search"
                className="field-control min-w-0"
                placeholder="Поиск по гостю"
                {...searchForm.register("search")}
              />
              <button className="button-secondary shrink-0" type="submit">
                Найти
              </button>
            </div>
            {searchForm.formState.errors.search && (
              <p className="mt-1 text-sm text-red-700" role="alert">
                {searchForm.formState.errors.search.message}
              </p>
            )}
          </form>
        </div>
      </section>

      {notice && (
        <p
          className={`notice mt-5 ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
          role="status"
        >
          {notice.message}
        </p>
      )}

      {reservationsQuery.isPending && (
        <div className="panel mt-5 overflow-hidden" role="status">
          <p className="border-b border-border px-5 py-4 text-sm text-secondary">
            Загружаем бронирования…
          </p>
          <div className="divide-y divide-border">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="h-16 animate-pulse bg-white" />
            ))}
          </div>
        </div>
      )}
      {reservationsQuery.isError && (
        <div className="notice notice-error mt-5" role="alert">
          <p>Не удалось загрузить список бронирований.</p>
          <button
            type="button"
            className="mt-2 font-semibold underline underline-offset-4"
            onClick={() => void reservationsQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}
      {!reservationsQuery.isPending &&
        !reservationsQuery.isError &&
        reservations.length === 0 && (
          <p className="empty-state mt-5">
            По выбранным фильтрам бронирований нет.
          </p>
        )}

      {reservations.length > 0 && (
        <>
          <div className="panel mt-5 hidden overflow-x-auto xl:block">
            <table className="data-table min-w-[850px]">
              <thead>
                <tr>
                  <th>Гость</th>
                  <th>Визит</th>
                  <th>Гости</th>
                  <th>Стол</th>
                  <th>Статус</th>
                  <th>Действия</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((reservation) => (
                  <ReservationTableRow
                    key={reservation.id}
                    reservation={reservation}
                    timezone={timezone}
                    readOnly={readOnly}
                    isPending={
                      statusMutation.isPending &&
                      statusMutation.variables?.id === reservation.id
                    }
                    onStatusChange={(status) => {
                      const confirmation =
                        reservationActionConfirmation(status);
                      if (confirmation && !window.confirm(confirmation)) return;
                      setNotice(null);
                      statusMutation.mutate({ id: reservation.id, status });
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:hidden">
            {reservations.map((reservation) => (
              <ReservationCard
                key={reservation.id}
                reservation={reservation}
                timezone={timezone}
                readOnly={readOnly}
                isPending={
                  statusMutation.isPending &&
                  statusMutation.variables?.id === reservation.id
                }
                onStatusChange={(status) => {
                  const confirmation = reservationActionConfirmation(status);
                  if (confirmation && !window.confirm(confirmation)) return;
                  setNotice(null);
                  statusMutation.mutate({ id: reservation.id, status });
                }}
              />
            ))}
          </div>
        </>
      )}
    </AdminShell>
  );
}

interface ReservationTableRowProps {
  reservation: AdminReservationRow;
  timezone: string;
  readOnly: boolean;
  isPending: boolean;
  onStatusChange: (status: ActionStatus) => void;
}

function ReservationTableRow({
  reservation,
  timezone,
  readOnly,
  isPending,
  onStatusChange,
}: ReservationTableRowProps) {
  const actions = availableReservationActions(reservation.status);

  return (
    <tr className="align-top">
      <td>
        <Link
          href={`/admin/reservations/${encodeURIComponent(reservation.id)}`}
          className="font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary-deep"
        >
          {reservation.customer.name}
        </Link>
        <p className="mt-1 text-xs text-secondary">
          {reservation.customer.phone}
        </p>
        {reservation.comment && (
          <p className="mt-2 max-w-56 text-xs leading-5 text-secondary">
            {reservation.comment}
          </p>
        )}
      </td>
      <td className="whitespace-nowrap text-foreground">
        {formatReservationDateTime(reservation.startsAt, timezone)}
      </td>
      <td>{reservation.guestCount}</td>
      <td>{reservation.table?.name ?? "Без стола"}</td>
      <td>
        <span
          className={`status-label status-${reservation.status.toLowerCase()}`}
        >
          {reservationStatusLabels[reservation.status]}
        </span>
      </td>
      <td>
        <ReservationActions
          readOnly={readOnly}
          actions={actions}
          isPending={isPending}
          onStatusChange={onStatusChange}
        />
      </td>
    </tr>
  );
}

function ReservationActions({
  readOnly,
  actions,
  isPending,
  onStatusChange,
}: {
  readOnly: boolean;
  actions: ActionStatus[];
  isPending: boolean;
  onStatusChange: (status: ActionStatus) => void;
}) {
  if (readOnly) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-secondary">
        <span className="size-1.5 rounded-full bg-plum" aria-hidden="true" />
        Только просмотр
      </span>
    );
  }

  if (actions.length === 0) {
    return (
      <span className="text-xs text-secondary">Нет доступных действий</span>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((status) => (
        <button
          key={status}
          className={
            status === ReservationStatus.CONFIRMED
              ? "button-primary min-h-8 px-2.5 py-1 text-xs"
              : "button-secondary min-h-8 px-2.5 py-1 text-xs"
          }
          type="button"
          disabled={isPending}
          onClick={() => onStatusChange(status)}
        >
          {isPending ? "Сохраняем…" : reservationStatusLabels[status]}
        </button>
      ))}
    </div>
  );
}

function ReservationCard({
  reservation,
  timezone,
  readOnly,
  isPending,
  onStatusChange,
}: ReservationTableRowProps) {
  const actions = availableReservationActions(reservation.status);

  return (
    <article className="panel p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/admin/reservations/${encodeURIComponent(reservation.id)}`}
            className="break-words font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary-deep"
          >
            {reservation.customer.name}
          </Link>
          <p className="mt-1 text-xs text-secondary">
            {reservation.customer.phone}
          </p>
        </div>
        <span
          className={`status-label status-${reservation.status.toLowerCase()}`}
        >
          {reservationStatusLabels[reservation.status]}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3 text-xs">
        <div className="min-w-0">
          <dt className="text-secondary">Визит</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatReservationDateTime(reservation.startsAt, timezone)}
          </dd>
        </div>
        <div>
          <dt className="text-secondary">Гости</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {reservation.guestCount}
          </dd>
        </div>
        <div>
          <dt className="text-secondary">Стол</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {reservation.table?.name ?? "Без стола"}
          </dd>
        </div>
      </dl>

      {reservation.comment && (
        <p className="mt-3 whitespace-pre-line border-t border-border pt-3 text-xs leading-5 text-secondary">
          {reservation.comment}
        </p>
      )}

      <div className="mt-3 border-t border-border pt-3">
        <ReservationActions
          readOnly={readOnly}
          actions={actions}
          isPending={isPending}
          onStatusChange={onStatusChange}
        />
      </div>
    </article>
  );
}
