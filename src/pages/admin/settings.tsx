import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { AdminShell } from "@/features/admin/admin-shell";
import { rolesForPermission } from "@/lib/staff-roles";
import {
  updateRestaurantSettingsSchema,
  type UpdateRestaurantSettingsInput,
} from "@/schemas/restaurant-settings";
import {
  fetchAdminSettings,
  updateAdminSettings,
} from "@/services/admin";
import type { AuthenticatedStaff } from "@/services/auth";
import { requireAdminPage } from "@/server/auth/guards";
import { ApiRequestError } from "@/types/api";

interface AdminSettingsPageProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<
  AdminSettingsPageProps
> = async (context) => {
  const access = await requireAdminPage(
    context,
    rolesForPermission("settings"),
  );

  if (!access.authorized) {
    return { redirect: { destination: access.destination, permanent: false } };
  }

  // Settings are never available to the demo account, even if its role is
  // changed by mistake. The API applies the same rule independently.
  if (access.staffUser.isDemo) {
    return { redirect: { destination: "/admin?forbidden=1", permanent: false } };
  }

  return { props: { staffUser: access.staffUser } };
};

const emptySettings: UpdateRestaurantSettingsInput = {
  openTime: "10:00",
  closeTime: "23:00",
  timezone: "Europe/Moscow",
  slotIntervalMinutes: 30,
  defaultDurationMinutes: 120,
  isActive: true,
};

const commonTimezones = [
  "Europe/Kaliningrad",
  "Europe/Moscow",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Omsk",
  "Asia/Novosibirsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Yakutsk",
  "Asia/Vladivostok",
  "Asia/Magadan",
  "Asia/Kamchatka",
  "UTC",
];

function settingsError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 400) {
      return "Проверьте настройки: сервер отклонил значения формы.";
    }
    if (error.status === 401) {
      return "Сеанс завершён. Войдите снова.";
    }
    return error.message;
  }

  return "Не удалось сохранить настройки. Попробуйте ещё раз.";
}

export default function AdminSettingsPage({
  staffUser,
}: AdminSettingsPageProps) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["admin-settings"],
    queryFn: fetchAdminSettings,
  });
  const [notice, setNotice] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const form = useForm<UpdateRestaurantSettingsInput>({
    resolver: zodResolver(updateRestaurantSettingsSchema),
    defaultValues: emptySettings,
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    const { openTime, closeTime, timezone } = settingsQuery.data;
    form.reset({
      openTime,
      closeTime,
      timezone,
      slotIntervalMinutes: settingsQuery.data.slotIntervalMinutes,
      defaultDurationMinutes: settingsQuery.data.defaultDurationMinutes,
      isActive: settingsQuery.data.isActive,
    });
  }, [settingsQuery.data, form]);

  const mutation = useMutation({
    mutationFn: updateAdminSettings,
    onSuccess: async (settings) => {
      queryClient.setQueryData(["admin-settings"], settings);
      setNotice({ kind: "success", message: "Настройки сохранены." });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
      ]);
    },
    onError: (error) =>
      setNotice({ kind: "error", message: settingsError(error) }),
  });

  const submit = form.handleSubmit((values) => {
    if (
      settingsQuery.data?.isActive &&
      !values.isActive &&
      !window.confirm(
        "Отключить ресторан? Гости перестанут видеть форму бронирования, пока ресторан снова не включат.",
      )
    ) {
      return;
    }

    setNotice(null);
    mutation.mutate(values);
  });

  const watchedValues = useWatch({ control: form.control });
  const values = { ...emptySettings, ...watchedValues };

  return (
    <AdminShell staffUser={staffUser} active="settings">
      <div>
        <p className="eyebrow">Tablehouse · Панель команды</p>
        <h1 className="mt-2 font-heading text-3xl text-foreground sm:text-4xl">
          Настройки ресторана
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-secondary">
          Часы работы, часовой пояс и параметры слотов сразу влияют на
          доступность и новые бронирования.
        </p>
      </div>

      {settingsQuery.isPending && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_0.65fr]" role="status">
          <div className="h-96 animate-pulse rounded-lg border border-border bg-white" />
          <div className="h-64 animate-pulse rounded-lg border border-border bg-white" />
          <span className="sr-only">Загружаем настройки…</span>
        </div>
      )}

      {settingsQuery.isError && (
        <div className="notice notice-error mt-6" role="alert">
          <p>Не удалось загрузить настройки ресторана.</p>
          <button
            type="button"
            className="mt-2 font-semibold underline underline-offset-4"
            onClick={() => void settingsQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {settingsQuery.data && (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_0.65fr] lg:gap-8">
          <form
            onSubmit={submit}
            noValidate
            className="panel p-5 sm:p-7"
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <label>
                <span className="field-label">Открытие</span>
                <input
                  type="time"
                  className="field-control"
                  aria-invalid={Boolean(form.formState.errors.openTime)}
                  {...form.register("openTime")}
                />
                {form.formState.errors.openTime && (
                  <p className="mt-1 text-sm text-red-700" role="alert">
                    {form.formState.errors.openTime.message}
                  </p>
                )}
              </label>

              <label>
                <span className="field-label">Закрытие</span>
                <input
                  type="time"
                  className="field-control"
                  aria-invalid={Boolean(form.formState.errors.closeTime)}
                  {...form.register("closeTime")}
                />
                {form.formState.errors.closeTime && (
                  <p className="mt-1 text-sm text-red-700" role="alert">
                    {form.formState.errors.closeTime.message}
                  </p>
                )}
              </label>

              <label className="sm:col-span-2">
                <span className="field-label">Часовой пояс</span>
                <input
                  list="timezone-options"
                  className="field-control"
                  aria-invalid={Boolean(form.formState.errors.timezone)}
                  {...form.register("timezone")}
                />
                <datalist id="timezone-options">
                  {commonTimezones.map((timezone) => (
                    <option key={timezone} value={timezone} />
                  ))}
                </datalist>
                {form.formState.errors.timezone && (
                  <p className="mt-1 text-sm text-red-700" role="alert">
                    {form.formState.errors.timezone.message}
                  </p>
                )}
                <span className="mt-1 block text-xs text-secondary">
                  IANA-название, например Europe/Moscow. Часы работы
                  интерпретируются в этом поясе.
                </span>
              </label>

              <label>
                <span className="field-label">Интервал бронирования, мин</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  step={5}
                  className="field-control"
                  aria-invalid={Boolean(
                    form.formState.errors.slotIntervalMinutes,
                  )}
                  {...form.register("slotIntervalMinutes", {
                    valueAsNumber: true,
                  })}
                />
                {form.formState.errors.slotIntervalMinutes && (
                  <p className="mt-1 text-sm text-red-700" role="alert">
                    {form.formState.errors.slotIntervalMinutes.message}
                  </p>
                )}
              </label>

              <label>
                <span className="field-label">Длительность визита, мин</span>
                <input
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  className="field-control"
                  aria-invalid={Boolean(
                    form.formState.errors.defaultDurationMinutes,
                  )}
                  {...form.register("defaultDurationMinutes", {
                    valueAsNumber: true,
                  })}
                />
                {form.formState.errors.defaultDurationMinutes && (
                  <p className="mt-1 text-sm text-red-700" role="alert">
                    {form.formState.errors.defaultDurationMinutes.message}
                  </p>
                )}
              </label>
            </div>

            <label className="mt-6 flex items-start gap-3 border-t border-border pt-5">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-[var(--primary-strong)]"
                {...form.register("isActive")}
              />
              <span>
                <span className="block text-sm font-semibold">
                  Ресторан принимает бронирования
                </span>
                <span className="mt-1 block text-xs leading-5 text-secondary">
                  Если выключить, публичная доступность вернёт «ресторан
                  недоступен», а панель продолжит работать.
                </span>
              </span>
            </label>

            {notice && (
              <p
                className={`notice mt-5 ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
                role="status"
              >
                {notice.message}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="button-primary"
                disabled={mutation.isPending || !form.formState.isDirty}
              >
                {mutation.isPending ? "Сохраняем…" : "Сохранить настройки"}
              </button>
              <button
                type="button"
                className="button-secondary"
                disabled={mutation.isPending || !form.formState.isDirty}
                onClick={() =>
                  form.reset(
                    settingsQuery.data
                      ? {
                          openTime: settingsQuery.data.openTime,
                          closeTime: settingsQuery.data.closeTime,
                          timezone: settingsQuery.data.timezone,
                          slotIntervalMinutes:
                            settingsQuery.data.slotIntervalMinutes,
                          defaultDurationMinutes:
                            settingsQuery.data.defaultDurationMinutes,
                          isActive: settingsQuery.data.isActive,
                        }
                      : emptySettings,
                  )
                }
              >
                Сбросить изменения
              </button>
            </div>
          </form>

          <aside className="panel h-fit p-5 sm:p-6">
            <p className="eyebrow">Сейчас в системе</p>
            <p className="mt-3 font-heading text-2xl">{settingsQuery.data.name}</p>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-secondary">Часы работы</dt>
                <dd className="mt-1 font-medium">
                  {values.openTime || "—"}–{values.closeTime || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-secondary">Часовой пояс</dt>
                <dd className="mt-1 font-medium">
                  {values.timezone || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-secondary">Слоты</dt>
                <dd className="mt-1 font-medium">
                  каждые {values.slotIntervalMinutes || "—"} мин · визит{" "}
                  {values.defaultDurationMinutes || "—"} мин
                </dd>
              </div>
              <div>
                <dt className="text-secondary">Приём броней</dt>
                <dd className="mt-1">
                  <span
                    className={`status-label ${values.isActive ? "status-confirmed" : "status-cancelled"}`}
                  >
                    {values.isActive ? "Включён" : "Отключён"}
                  </span>
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      )}
    </AdminShell>
  );
}