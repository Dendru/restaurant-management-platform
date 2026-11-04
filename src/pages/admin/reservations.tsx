import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import { useRouter } from "next/router";
import { useState } from "react";
import { AdminShell } from "@/features/admin/admin-shell";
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

const statusLabels: Record<ReservationStatus, string> = {
  PENDING: "Ожидает",
  CONFIRMED: "Подтверждена",
  CANCELLED: "Отменена",
  COMPLETED: "Завершена",
  NO_SHOW: "Неявка",
};

const statusOptions: Array<{ value: ReservationStatus | ""; label: string }> = [
  { value: "", label: "Все статусы" },
  { value: ReservationStatus.PENDING, label: statusLabels.PENDING },
  { value: ReservationStatus.CONFIRMED, label: statusLabels.CONFIRMED },
  { value: ReservationStatus.CANCELLED, label: statusLabels.CANCELLED },
  { value: ReservationStatus.COMPLETED, label: statusLabels.COMPLETED },
  { value: ReservationStatus.NO_SHOW, label: statusLabels.NO_SHOW },
];

type ActionStatus = Exclude<ReservationStatus, "PENDING">;

function availableActions(status: ReservationStatus): ActionStatus[] {
  if (status === ReservationStatus.PENDING) {
    return [ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED];
  }
  if (status === ReservationStatus.CONFIRMED) {
    return [
      ReservationStatus.COMPLETED,
      ReservationStatus.NO_SHOW,
      ReservationStatus.CANCELLED,
    ];
  }
  return [];
}

function formatReservationDateTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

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
        message: `Статус изменён: ${statusLabels[reservation.status]}.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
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

  return (
    <AdminShell staffUser={staffUser} active="reservations">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow">Tablehouse · Панель команды</p>
          <h1 className="mt-2 font-serif text-4xl">Бронирования</h1>
          <p className="mt-2 text-sm text-secondary">
            {reservationsQuery.data
              ? `${reservations.length} записей`
              : "Список гостей и статусов"}
          </p>
        </div>
      </div>

      <section
        className="mt-7 border-y border-border py-5"
        aria-label="Фильтры бронирований"
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_2fr]">
          <label>
            <span className="field-label">Статус</span>
            <select
              className="field-control"
              value={
                statusOptions.some(({ value }) => value === statusValue)
                  ? statusValue
                  : ""
              }
              onChange={(event) =>
                void setUrlFilters({ status: event.currentTarget.value })
              }
            >
              {statusOptions.map((option) => (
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
                className="field-control"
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
          className={`mt-5 border-l-2 px-4 py-3 text-sm ${notice.kind === "error" ? "border-red-700 bg-red-50 text-red-800" : "border-primary bg-primary/10 text-foreground"}`}
          role="status"
        >
          {notice.message}
        </p>
      )}

      {reservationsQuery.isPending && (
        <p className="py-10 text-sm text-secondary" role="status">
          Загружаем бронирования…
        </p>
      )}
      {reservationsQuery.isError && (
        <div
          className="mt-6 border border-red-200 bg-red-50 p-5 text-sm text-red-800"
          role="alert"
        >
          <p>Не удалось загрузить список бронирований.</p>
          <button
            type="button"
            className="mt-2 font-semibold underline"
            onClick={() => void reservationsQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}
      {!reservationsQuery.isPending &&
        !reservationsQuery.isError &&
        reservations.length === 0 && (
          <p className="border-b border-border py-10 text-sm text-secondary">
            По выбранным фильтрам бронирований нет.
          </p>
        )}

      {reservations.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase text-secondary">
                <th className="py-3 pr-4 font-medium">Гость</th>
                <th className="py-3 pr-4 font-medium">Визит</th>
                <th className="py-3 pr-4 font-medium">Гости</th>
                <th className="py-3 pr-4 font-medium">Стол</th>
                <th className="py-3 pr-4 font-medium">Статус</th>
                <th className="py-3 font-medium">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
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
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}

interface ReservationTableRowProps {
  reservation: AdminReservationRow;
  timezone: string;
  isPending: boolean;
  onStatusChange: (status: ActionStatus) => void;
}

function ReservationTableRow({
  reservation,
  timezone,
  isPending,
  onStatusChange,
}: ReservationTableRowProps) {
  const actions = availableActions(reservation.status);

  return (
    <tr className="align-top">
      <td className="py-4 pr-4">
        <p className="font-medium text-foreground">
          {reservation.customer.name}
        </p>
        <p className="mt-1 text-xs text-secondary">
          {reservation.customer.phone}
        </p>
        {reservation.comment && (
          <p className="mt-2 max-w-56 text-xs leading-5 text-secondary">
            {reservation.comment}
          </p>
        )}
      </td>
      <td className="whitespace-nowrap py-4 pr-4 text-foreground">
        {formatReservationDateTime(reservation.startsAt, timezone)}
      </td>
      <td className="py-4 pr-4">{reservation.guestCount}</td>
      <td className="py-4 pr-4">{reservation.table?.name ?? "Без стола"}</td>
      <td className="py-4 pr-4">
        <span
          className={`status-label status-${reservation.status.toLowerCase()}`}
        >
          {statusLabels[reservation.status]}
        </span>
      </td>
      <td className="py-4">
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
              {isPending ? "Сохраняем…" : statusLabels[status]}
            </button>
          ))}
          {actions.length === 0 && (
            <span className="text-xs text-secondary">
              Нет доступных действий
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}
