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
  type ActionStatus,
} from "@/features/admin/reservation-status";
import {
  fetchAdminFloor,
  fetchAdminReservation,
  reassignAdminReservationTable,
  updateAdminReservationStatus,
} from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import { ApiRequestError } from "@/types/api";

interface AdminReservationDetailPageProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<
  AdminReservationDetailPageProps
> = async (context) => {
  const access = await requireAdminPage(context);

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

function actionError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return "Сеанс завершён. Войдите снова.";
    return error.message;
  }
  return "Не удалось изменить бронирование. Попробуйте ещё раз.";
}

export default function AdminReservationDetailPage({
  staffUser,
}: AdminReservationDetailPageProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const reservationId =
    typeof router.query.id === "string" ? router.query.id : "";
  const [notice, setNotice] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string>("");

  const detailQuery = useQuery({
    queryKey: ["admin-reservation", reservationId],
    queryFn: () => fetchAdminReservation(reservationId),
    enabled: router.isReady && Boolean(reservationId),
  });
  const floorQuery = useQuery({
    queryKey: ["admin-floor"],
    queryFn: fetchAdminFloor,
    enabled: detailQuery.isSuccess,
  });

  async function refreshReservation() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["admin-reservation", reservationId],
      }),
      queryClient.invalidateQueries({ queryKey: ["admin-reservations"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-floor"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
    ]);
  }

  const statusMutation = useMutation({
    mutationFn: (status: ActionStatus) =>
      updateAdminReservationStatus(reservationId, { status }),
    onSuccess: async (reservation) => {
      setNotice({
        kind: "success",
        message: `Статус изменён: ${reservationStatusLabels[reservation.status]}.`,
      });
      await refreshReservation();
    },
    onError: (error) => setNotice({ kind: "error", message: actionError(error) }),
  });

  const reassignMutation = useMutation({
    mutationFn: (tableId: string) =>
      reassignAdminReservationTable(reservationId, { tableId }),
    onSuccess: async (reservation) => {
      setSelectedTableId("");
      setNotice({
        kind: "success",
        message: `Стол переназначен: ${reservation.table?.name ?? "—"}.`,
      });
      await refreshReservation();
    },
    onError: (error) => setNotice({ kind: "error", message: actionError(error) }),
  });

  const reservation = detailQuery.data;
  const timezone = reservation?.timezone ?? "UTC";
  const actions = reservation
    ? availableReservationActions(reservation.status)
    : [];
  const editable =
    reservation?.status === "PENDING" || reservation?.status === "CONFIRMED";
  const tables = (floorQuery.data?.tables ?? []).filter(
    (table) =>
      table.isActive &&
      table.zone.isActive &&
      reservation !== undefined &&
      table.capacity >= reservation.guestCount,
  );
  const busy = statusMutation.isPending || reassignMutation.isPending;
  const readOnly = staffUser.isDemo;

  return (
    <AdminShell staffUser={staffUser} active="reservations">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Tablehouse · Панель команды</p>
          <h1 className="mt-2 font-serif text-4xl">Детали бронирования</h1>
          <p className="mt-2 text-sm text-secondary">
            <Link
              href="/admin/reservations"
              className="underline decoration-primary decoration-2 underline-offset-4"
            >
              ← Ко всем бронированиям
            </Link>
          </p>
        </div>
      </div>

      {notice && (
        <p
          className={`mt-5 border-l-2 px-4 py-3 text-sm ${notice.kind === "error" ? "border-red-700 bg-red-50 text-red-800" : "border-primary bg-primary/10 text-foreground"}`}
          role="status"
        >
          {notice.message}
        </p>
      )}

      {detailQuery.isPending && (
        <p className="py-10 text-sm text-secondary" role="status">
          Загружаем бронирование…
        </p>
      )}

      {detailQuery.isError && (
        <div
          className="mt-6 border border-red-200 bg-red-50 p-5 text-sm text-red-800"
          role="alert"
        >
          <p>
            {detailQuery.error instanceof ApiRequestError &&
            detailQuery.error.status === 404
              ? "Бронирование не найдено."
              : "Не удалось загрузить бронирование."}
          </p>
          <button
            type="button"
            className="mt-2 font-semibold underline"
            onClick={() => void detailQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {reservation && (
        <div className="mt-8 grid gap-8 lg:grid-cols-[1.35fr_0.65fr]">
          <section className="border border-border bg-white p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
              <div>
                <p className="eyebrow">Код {reservation.confirmationCode}</p>
                <h2 className="mt-1 font-serif text-2xl">
                  {reservation.customer.name}
                </h2>
                <p className="mt-1 text-sm text-secondary">
                  {reservation.customer.phone}
                </p>
              </div>
              <span
                className={`status-label status-${reservation.status.toLowerCase()}`}
              >
                {reservationStatusLabels[reservation.status]}
              </span>
            </div>

            <dl className="mt-5 grid gap-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase text-secondary">Визит</dt>
                <dd className="mt-1 text-sm font-medium">
                  {formatReservationDateTime(reservation.startsAt, timezone)}
                </dd>
                <dd className="mt-1 text-xs text-secondary">
                  до {formatReservationDateTime(reservation.endsAt, timezone)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-secondary">Гостей</dt>
                <dd className="mt-1 text-sm font-medium">
                  {reservation.guestCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-secondary">Стол</dt>
                <dd className="mt-1 text-sm font-medium">
                  {reservation.table
                    ? `${reservation.table.name} · ${reservation.table.zone.name}`
                    : "Не назначен"}
                </dd>
                {reservation.table && (
                  <dd className="mt-1 text-xs text-secondary">
                    вместимость {reservation.table.capacity} мест
                    {reservation.table.isActive ? "" : " · стол отключён"}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs uppercase text-secondary">Создана</dt>
                <dd className="mt-1 text-sm font-medium">
                  {formatReservationDateTime(reservation.createdAt, timezone)}
                </dd>
              </div>
              {reservation.comment && (
                <div className="sm:col-span-2">
                  <dt className="text-xs uppercase text-secondary">Комментарий</dt>
                  <dd className="mt-1 whitespace-pre-line text-sm">
                    {reservation.comment}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-7 border-t border-border pt-5">
              <p className="text-sm font-semibold">Действия со статусом</p>
              {readOnly ? (
                <p className="mt-2 text-sm text-secondary">
                  Демонстрационный режим: изменение статуса недоступно.
                </p>
              ) : actions.length === 0 ? (
                <p className="mt-2 text-sm text-secondary">
                  Статус «{reservationStatusLabels[reservation.status]}»
                  окончательный — изменить его через интерфейс нельзя.
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {actions.map((status) => (
                    <button
                      key={status}
                      type="button"
                      className={
                        status === "CONFIRMED"
                          ? "button-primary min-h-9 px-3 py-1.5 text-xs"
                          : "button-secondary min-h-9 px-3 py-1.5 text-xs"
                      }
                      disabled={busy}
                      onClick={() => {
                        const confirmation =
                          reservationActionConfirmation(status);
                        if (confirmation && !window.confirm(confirmation)) return;
                        setNotice(null);
                        statusMutation.mutate(status);
                      }}
                    >
                      {statusMutation.isPending
                        ? "Сохраняем…"
                        : reservationStatusLabels[status]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <aside className="h-fit border border-border bg-white p-5 sm:p-6">
            <p className="eyebrow">Переназначение стола</p>
            {readOnly ? (
              <p className="mt-3 text-sm text-secondary">
                Демонстрационный режим: переназначение стола недоступно.
              </p>
            ) : !editable ? (
              <p className="mt-3 text-sm text-secondary">
                Переназначить стол можно только для бронирований в статусах
                «Ожидает» и «Подтверждена».
              </p>
            ) : floorQuery.isPending ? (
              <p className="mt-3 text-sm text-secondary" role="status">
                Загружаем столы…
              </p>
            ) : floorQuery.isError ? (
              <p className="mt-3 text-sm text-red-700" role="alert">
                Не удалось загрузить список столов.
              </p>
            ) : tables.length === 0 ? (
              <p className="mt-3 text-sm text-secondary">
                Нет активных столов подходящей вместимости ({reservation.guestCount}{" "}
                мест). Добавьте столы в разделе «Зал и столы».
              </p>
            ) : (
              <form
                className="mt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!selectedTableId) return;
                  setNotice(null);
                  reassignMutation.mutate(selectedTableId);
                }}
              >
                <label>
                  <span className="field-label">Новый стол</span>
                  <select
                    className="field-control"
                    value={selectedTableId}
                    onChange={(event) =>
                      setSelectedTableId(event.currentTarget.value)
                    }
                  >
                    <option value="">Выберите стол</option>
                    {tables.map((table) => (
                      <option key={table.id} value={table.id}>
                        {table.name} · {table.zone.name} · {table.capacity} мест
                      </option>
                    ))}
                  </select>
                </label>
                {reservation.table && (
                  <p className="mt-2 text-xs text-secondary">
                    Текущий стол: {reservation.table.name}. Занятость и
                    вместимость проверяются на сервере при сохранении.
                  </p>
                )}
                <button
                  type="submit"
                  className="button-primary mt-4 min-h-9 px-3 py-1.5 text-xs"
                  disabled={
                    busy ||
                    !selectedTableId ||
                    selectedTableId === reservation.table?.id
                  }
                >
                  {reassignMutation.isPending
                    ? "Переназначаем…"
                    : "Переназначить стол"}
                </button>
              </form>
            )}
          </aside>
        </div>
      )}
    </AdminShell>
  );
}