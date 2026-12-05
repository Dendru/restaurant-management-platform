import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { AdminShell } from "@/features/admin/admin-shell";
import { FloorPlan } from "@/features/admin/floor-plan";
import {
  roleHasPermission,
  rolesForPermission,
} from "@/lib/staff-roles";
import type { SaveFloorLayoutInput } from "@/schemas/floor";
import { updateTableSchema, updateZoneSchema } from "@/schemas/floor";
import {
  createAdminTable,
  createAdminZone,
  deleteAdminTable,
  deleteAdminZone,
  fetchAdminFloor,
  saveAdminFloorLayout,
  updateAdminTable,
  updateAdminZone,
} from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import type {
  AdminTableRow,
  AdminZoneRow,
} from "@/server/services/admin-floor";
import { ApiRequestError } from "@/types/api";

interface AdminFloorPageProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<
  AdminFloorPageProps
> = async (context) => {
  const access = await requireAdminPage(context, rolesForPermission("floor"));

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

interface ZoneFormValues {
  name: string;
  isActive: boolean;
}

interface TableFormValues {
  name: string;
  capacity: number;
  zoneId: string;
  isActive: boolean;
}

const emptyZoneForm: ZoneFormValues = { name: "", isActive: true };
const emptyTableForm: TableFormValues = {
  name: "",
  capacity: 2,
  zoneId: "",
  isActive: true,
};

function floorError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) {
      return "Сеанс завершён. Войдите снова.";
    }
    return error.message;
  }

  return "Не удалось выполнить операцию. Попробуйте ещё раз.";
}

export default function AdminFloorPage({ staffUser }: AdminFloorPageProps) {
  const queryClient = useQueryClient();
  const canManageFloor =
    roleHasPermission(staffUser.role, "floorManage") && !staffUser.isDemo;
  const floorQuery = useQuery({
    queryKey: ["admin-floor"],
    queryFn: fetchAdminFloor,
    // Occupancy changes as reservations start and end, so keep the visible
    // plan reasonably fresh even if the page stays open for a whole shift.
    refetchInterval: 60_000,
  });
  const [notice, setNotice] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);

  const zoneForm = useForm<ZoneFormValues>({
    resolver: zodResolver(updateZoneSchema),
    defaultValues: emptyZoneForm,
  });
  const tableForm = useForm<TableFormValues>({
    resolver: zodResolver(updateTableSchema),
    defaultValues: emptyTableForm,
  });

  const zones = useMemo(
    () => floorQuery.data?.zones ?? [],
    [floorQuery.data],
  );
  const tables = useMemo(
    () => floorQuery.data?.tables ?? [],
    [floorQuery.data],
  );

  useEffect(() => {
    if (
      !editingTableId &&
      !tableForm.getValues("zoneId") &&
      zones.length > 0
    ) {
      tableForm.setValue("zoneId", zones[0].id);
    }
  }, [editingTableId, tableForm, zones]);

  async function refreshFloor() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-floor"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-settings"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
    ]);
  }

  async function saveLayout(input: SaveFloorLayoutInput) {
    const data = await saveAdminFloorLayout(input);
    queryClient.setQueryData(["admin-floor"], data);
    setNotice({ kind: "success", message: "Схема зала сохранена." });
    return data;
  }

  const zoneMutation = useMutation({
    mutationFn: (values: ZoneFormValues) =>
      editingZoneId
        ? updateAdminZone(editingZoneId, values)
        : createAdminZone(values),
    onSuccess: async () => {
      setNotice({
        kind: "success",
        message: editingZoneId ? "Зона обновлена." : "Зона создана.",
      });
      setEditingZoneId(null);
      zoneForm.reset(emptyZoneForm);
      await refreshFloor();
    },
    onError: (error) => setNotice({ kind: "error", message: floorError(error) }),
  });

  const tableMutation = useMutation({
    mutationFn: (values: TableFormValues) =>
      editingTableId
        ? updateAdminTable(editingTableId, values)
        : createAdminTable(values),
    onSuccess: async () => {
      setNotice({
        kind: "success",
        message: editingTableId ? "Стол обновлён." : "Стол создан.",
      });
      setEditingTableId(null);
      tableForm.reset({
        ...emptyTableForm,
        zoneId: zones[0]?.id ?? "",
      });
      await refreshFloor();
    },
    onError: (error) => setNotice({ kind: "error", message: floorError(error) }),
  });

  const deleteZoneMutation = useMutation({
    mutationFn: deleteAdminZone,
    onSuccess: async () => {
      setNotice({ kind: "success", message: "Зона удалена." });
      if (editingZoneId) {
        setEditingZoneId(null);
        zoneForm.reset(emptyZoneForm);
      }
      await refreshFloor();
    },
    onError: (error) => setNotice({ kind: "error", message: floorError(error) }),
  });

  const deleteTableMutation = useMutation({
    mutationFn: deleteAdminTable,
    onSuccess: async () => {
      setNotice({ kind: "success", message: "Стол удалён." });
      if (editingTableId) {
        setEditingTableId(null);
        tableForm.reset({ ...emptyTableForm, zoneId: zones[0]?.id ?? "" });
      }
      await refreshFloor();
    },
    onError: (error) => setNotice({ kind: "error", message: floorError(error) }),
  });

  const submitZone = zoneForm.handleSubmit((values) => {
    setNotice(null);
    zoneMutation.mutate(values);
  });

  const submitTable = tableForm.handleSubmit((values) => {
    setNotice(null);
    tableMutation.mutate(values);
  });

  function startZoneEdit(zone: AdminZoneRow) {
    setNotice(null);
    setEditingZoneId(zone.id);
    zoneForm.reset({ name: zone.name, isActive: zone.isActive });
  }

  function startZoneCreate() {
    setNotice(null);
    setEditingZoneId(null);
    zoneForm.reset(emptyZoneForm);
  }

  function deleteZone(zone: AdminZoneRow) {
    if (
      !window.confirm(
        `Удалить зону «${zone.name}»? Действие необратимо. Зону со столами удалить нельзя.`,
      )
    ) {
      return;
    }
    setNotice(null);
    deleteZoneMutation.mutate(zone.id);
  }

  function scrollToTableForm() {
    window.setTimeout(() => {
      document
        .getElementById("table-form")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
  }

  function startTableEdit(table: AdminTableRow) {
    setNotice(null);
    setEditingTableId(table.id);
    tableForm.reset({
      name: table.name,
      capacity: table.capacity,
      zoneId: table.zone.id,
      isActive: table.isActive,
    });
    scrollToTableForm();
  }

  function startTableCreate(zoneId?: string) {
    setNotice(null);
    setEditingTableId(null);
    tableForm.reset({
      ...emptyTableForm,
      zoneId: zoneId ?? zones[0]?.id ?? "",
    });
    scrollToTableForm();
  }

  function deleteTable(table: AdminTableRow) {
    if (
      !window.confirm(
        `Удалить стол «${table.name}»? Стол с историей бронирований удалить нельзя — вместо этого отключите его.`,
      )
    ) {
      return;
    }
    setNotice(null);
    deleteTableMutation.mutate(table.id);
  }

  const busy =
    zoneMutation.isPending ||
    tableMutation.isPending ||
    deleteZoneMutation.isPending ||
    deleteTableMutation.isPending;

  return (
    <AdminShell staffUser={staffUser} active="floor">
      <div>
        <p className="eyebrow">Tablehouse · Панель команды</p>
        <h1 className="mt-2 font-heading text-3xl text-foreground sm:text-4xl">
          Зал и столы
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-secondary">
          Зоны и столы, из которых сервер выбирает место для брони. Отключённые
          столы не участвуют в новых бронированиях.
        </p>
      </div>

      {notice && (
        <p
          className={`notice mt-5 ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
          role="status"
        >
          {notice.message}
        </p>
      )}

      {floorQuery.isPending && (
        <div className="mt-6 space-y-4" role="status">
          <div className="h-16 animate-pulse rounded-lg border border-border bg-white" />
          <div className="h-72 animate-pulse rounded-lg border border-border bg-white" />
          <span className="sr-only">Загружаем зал…</span>
        </div>
      )}

      {floorQuery.isError && (
        <div className="notice notice-error mt-6" role="alert">
          <p>Не удалось загрузить зоны и столы.</p>
          <button
            type="button"
            className="mt-2 font-semibold underline underline-offset-4"
            onClick={() => void floorQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {floorQuery.data && (
        <>
          <section aria-labelledby="floor-plan-title" className="mt-8">
            <div className="border-b border-border pb-4">
              <p className="eyebrow">Живая схема</p>
              <h2
                id="floor-plan-title"
                className="mt-1 font-heading text-2xl"
              >
                План зала
              </h2>
              <p className="mt-2 max-w-3xl text-sm text-secondary">
                Расположение столов сохраняется на сервере. Цвет стола
                показывает занятость по текущим бронированиям; данные
                обновляются автоматически.
              </p>
            </div>
            <div className="mt-4">
              <FloorPlan
                data={floorQuery.data}
                canEdit={canManageFloor}
                onSave={saveLayout}
                onCreateTable={startTableCreate}
                onEditTable={startTableEdit}
                onDeleteTable={deleteTable}
              />
            </div>
          </section>

          <div className="mt-8 grid gap-6 xl:grid-cols-2">
            <section
              className="panel p-4 sm:p-5"
              aria-labelledby="zones-title"
            >
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="eyebrow">Структура зала</p>
                  <h2 id="zones-title" className="mt-1 font-heading text-2xl">
                    Зоны
                  </h2>
                </div>
                {canManageFloor && (
                  <button
                    type="button"
                    className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                    onClick={startZoneCreate}
                  >
                    Новая зона
                  </button>
                )}
              </div>

              {canManageFloor && (
                <form
                  onSubmit={submitZone}
                  noValidate
                  className="mt-4 rounded-md border border-border bg-surface-subtle p-4"
                >
                  <p className="text-sm font-semibold">
                    {editingZoneId
                      ? "Редактирование зоны"
                      : "Создание зоны"}
                  </p>
                  <div className="mt-3 flex flex-col gap-3">
                    <label>
                      <span className="field-label">Название</span>
                      <input
                        className="field-control"
                        aria-invalid={Boolean(zoneForm.formState.errors.name)}
                        {...zoneForm.register("name")}
                      />
                      {zoneForm.formState.errors.name && (
                        <p className="mt-1 text-sm text-red-700" role="alert">
                          {zoneForm.formState.errors.name.message}
                        </p>
                      )}
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary-strong)]"
                        {...zoneForm.register("isActive")}
                      />
                      Зона активна
                    </label>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="button-primary min-h-9 px-3 py-1.5 text-xs"
                      disabled={busy}
                    >
                      {zoneMutation.isPending
                        ? "Сохраняем…"
                        : editingZoneId
                          ? "Сохранить зону"
                          : "Создать зону"}
                    </button>
                    {editingZoneId && (
                      <button
                        type="button"
                        className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                        disabled={busy}
                        onClick={startZoneCreate}
                      >
                        Отмена
                      </button>
                    )}
                  </div>
                </form>
              )}

              {zones.length === 0 ? (
                <p className="empty-state mt-4">
                  Зон пока нет. Создайте первую зону, затем добавьте столы.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-border">
                  {zones.map((zone) => (
                    <li key={zone.id} className="py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">{zone.name}</p>
                          <p className="mt-1 text-xs text-secondary">
                            {zone.tableCount} столов · активных{" "}
                            {zone.activeTableCount} ·{" "}
                            {zone.isActive
                              ? "зона активна"
                              : "зона отключена"}
                          </p>
                        </div>
                        {canManageFloor && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="button-secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => startZoneEdit(zone)}
                            >
                              Изменить
                            </button>
                            <button
                              type="button"
                              className="button-secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy || zone.tableCount > 0}
                              title={
                                zone.tableCount > 0
                                  ? "Сначала удалите или перенесите столы"
                                  : undefined
                              }
                              onClick={() => deleteZone(zone)}
                            >
                              Удалить
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              className="panel p-4 sm:p-5"
              aria-labelledby="tables-title"
            >
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="eyebrow">Посадочные места</p>
                  <h2 id="tables-title" className="mt-1 font-heading text-2xl">
                    Столы
                  </h2>
                </div>
                {canManageFloor && (
                  <button
                    type="button"
                    className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                    onClick={() => startTableCreate()}
                    disabled={zones.length === 0}
                    title={
                      zones.length === 0
                        ? "Сначала создайте хотя бы одну зону"
                        : undefined
                    }
                  >
                    Новый стол
                  </button>
                )}
              </div>

              {zones.length === 0 ? (
                <p className="empty-state mt-4">
                  Чтобы добавить стол, сначала создайте зону.
                </p>
              ) : canManageFloor ? (
                <form
                  id="table-form"
                  onSubmit={submitTable}
                  noValidate
                  className="mt-4 rounded-md border border-border bg-surface-subtle p-4"
                >
                  <p className="text-sm font-semibold">
                    {editingTableId
                      ? "Редактирование стола"
                      : "Создание стола"}
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className="field-label">Название</span>
                      <input
                        className="field-control"
                        aria-invalid={Boolean(tableForm.formState.errors.name)}
                        {...tableForm.register("name")}
                      />
                      {tableForm.formState.errors.name && (
                        <p className="mt-1 text-sm text-red-700" role="alert">
                          {tableForm.formState.errors.name.message}
                        </p>
                      )}
                    </label>
                    <label>
                      <span className="field-label">Мест</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        className="field-control"
                        aria-invalid={Boolean(
                          tableForm.formState.errors.capacity,
                        )}
                        {...tableForm.register("capacity", {
                          valueAsNumber: true,
                        })}
                      />
                      {tableForm.formState.errors.capacity && (
                        <p className="mt-1 text-sm text-red-700" role="alert">
                          {tableForm.formState.errors.capacity.message}
                        </p>
                      )}
                    </label>
                    <label className="sm:col-span-2">
                      <span className="field-label">Зона</span>
                      <select
                        className="field-control"
                        aria-invalid={Boolean(
                          tableForm.formState.errors.zoneId,
                        )}
                        {...tableForm.register("zoneId")}
                      >
                        <option value="">Выберите зону</option>
                        {zones.map((zone) => (
                          <option key={zone.id} value={zone.id}>
                            {zone.name}
                            {zone.isActive ? "" : " (отключена)"}
                          </option>
                        ))}
                      </select>
                      {tableForm.formState.errors.zoneId && (
                        <p className="mt-1 text-sm text-red-700" role="alert">
                          {tableForm.formState.errors.zoneId.message}
                        </p>
                      )}
                    </label>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--primary-strong)]"
                      {...tableForm.register("isActive")}
                    />
                    Стол доступен для новых броней
                  </label>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="button-primary min-h-9 px-3 py-1.5 text-xs"
                      disabled={busy}
                    >
                      {tableMutation.isPending
                        ? "Сохраняем…"
                        : editingTableId
                          ? "Сохранить стол"
                          : "Создать стол"}
                    </button>
                    {editingTableId && (
                      <button
                        type="button"
                        className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                        disabled={busy}
                        onClick={() => startTableCreate()}
                      >
                        Отмена
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <p className="notice notice-info mt-4">
                  {staffUser.isDemo
                    ? "Демонстрационный режим: изменение зала недоступно."
                    : "Добавлять и изменять столы могут владелец и менеджер."}
                </p>
              )}

              {tables.length === 0 ? (
                <p className="empty-state mt-4">Столов пока нет.</p>
              ) : (
                <ul className="mt-2 divide-y divide-border">
                  {tables.map((table) => (
                    <li key={table.id} className="py-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold">
                            {table.name}{" "}
                            {!table.isActive && (
                              <span className="status-label status-cancelled ml-1">
                                Отключён
                              </span>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-secondary">
                            {table.zone.name} · {table.capacity} мест
                          </p>
                        </div>
                        {canManageFloor && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="button-secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => startTableEdit(table)}
                            >
                              Изменить
                            </button>
                            <button
                              type="button"
                              className="button-secondary min-h-8 px-2.5 py-1 text-xs"
                              disabled={busy}
                              onClick={() => deleteTable(table)}
                            >
                              Удалить
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </AdminShell>
  );
}