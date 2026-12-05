import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GetServerSideProps } from "next";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { AdminShell } from "@/features/admin/admin-shell";
import {
  createStaffSchema,
  updateStaffPasswordSchema,
  type CreateStaffInput,
  type UpdateStaffPasswordInput,
} from "@/schemas/staff";
import {
  STAFF_ROLE_DESCRIPTIONS,
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  rolesForPermission,
  type StaffRole,
} from "@/lib/staff-roles";
import type { AuthenticatedStaff } from "@/services/auth";
import {
  createAdminStaff,
  fetchAdminStaff,
  updateAdminStaff,
  updateAdminStaffPassword,
} from "@/services/staff";
import { requireAdminPage } from "@/server/auth/guards";
import type {
  AdminStaffRow,
} from "@/server/services/staff";
import { ApiRequestError } from "@/types/api";

interface AdminStaffPageProps {
  staffUser: AuthenticatedStaff;
}

export const getServerSideProps: GetServerSideProps<AdminStaffPageProps> =
  async (context) => {
    const access = await requireAdminPage(
      context,
      rolesForPermission("staff"),
    );

    if (!access.authorized) {
      return {
        redirect: { destination: access.destination, permanent: false },
      };
    }

    // Staff management is never available to the demo account, even if its
    // role is changed by mistake. The API applies the same rule independently.
    if (access.staffUser.isDemo) {
      return {
        redirect: { destination: "/admin?forbidden=1", permanent: false },
      };
    }

    return { props: { staffUser: access.staffUser } };
  };

interface Notice {
  kind: "success" | "error";
  message: string;
}

const emptyStaffForm: CreateStaffInput = {
  email: "",
  password: "",
  role: "HOST",
};

function staffError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return "Сеанс завершён. Войдите снова.";
    if (error.status === 403)
      return "Недостаточно прав для управления сотрудниками.";
    return error.message;
  }

  return "Не удалось выполнить операцию. Попробуйте ещё раз.";
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
  }).format(new Date(value));
}

export default function AdminStaffPage({ staffUser }: AdminStaffPageProps) {
  const queryClient = useQueryClient();
  const staffQuery = useQuery({
    queryKey: ["admin-staff"],
    queryFn: fetchAdminStaff,
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [passwordFor, setPasswordFor] = useState<AdminStaffRow | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const createForm = useForm<CreateStaffInput>({
    resolver: zodResolver(createStaffSchema),
    defaultValues: emptyStaffForm,
  });
  const passwordForm = useForm<UpdateStaffPasswordInput>({
    resolver: zodResolver(updateStaffPasswordSchema),
    defaultValues: { password: "" },
  });
  const createRole =
    useWatch({ control: createForm.control, name: "role" }) ?? "HOST";

  async function refreshStaff() {
    await queryClient.invalidateQueries({ queryKey: ["admin-staff"] });
  }

  const createMutation = useMutation({
    mutationFn: createAdminStaff,
    onSuccess: async (created) => {
      setNotice({
        kind: "success",
        message: `Сотрудник ${created.email} добавлен.`,
      });
      createForm.reset(emptyStaffForm);
      await refreshStaff();
    },
    onError: (error) => setNotice({ kind: "error", message: staffError(error) }),
  });

  const updateMutation = useMutation({
    mutationFn: (input: {
      id: string;
      role?: StaffRole;
      isActive?: boolean;
    }) => updateAdminStaff(input.id, { role: input.role, isActive: input.isActive }),
    onMutate: (input) => setPendingId(input.id),
    onSuccess: async (updated) => {
      setNotice({
        kind: "success",
        message: `Данные ${updated.email} обновлены.`,
      });
      await refreshStaff();
    },
    onError: (error) => setNotice({ kind: "error", message: staffError(error) }),
    onSettled: () => setPendingId(null),
  });

  const passwordMutation = useMutation({
    mutationFn: (input: { id: string; password: string }) =>
      updateAdminStaffPassword(input.id, input.password),
    onSuccess: async () => {
      setNotice({ kind: "success", message: "Пароль сотрудника обновлён." });
      setPasswordFor(null);
      passwordForm.reset({ password: "" });
    },
    onError: (error) => setNotice({ kind: "error", message: staffError(error) }),
  });

  const submitCreate = createForm.handleSubmit((values) => {
    setNotice(null);
    createMutation.mutate(values);
  });

  const submitPassword = passwordForm.handleSubmit((values) => {
    if (!passwordFor) return;
    setNotice(null);
    passwordMutation.mutate({ id: passwordFor.id, password: values.password });
  });

  function changeRole(staff: AdminStaffRow, role: StaffRole) {
    if (role === staff.role) return;
    if (
      staff.isLastOwner &&
      !window.confirm(
        "Это последний владелец ресторана. Сначала назначьте другого владельца.",
      )
    ) {
      return;
    }
    setNotice(null);
    updateMutation.mutate({ id: staff.id, role });
  }

  function toggleActive(staff: AdminStaffRow) {
    if (!staff.isActive) {
      setNotice(null);
      updateMutation.mutate({ id: staff.id, isActive: true });
      return;
    }

    if (staff.isLastOwner) {
      setNotice({
        kind: "error",
        message:
          "Нельзя деактивировать последнего владельца ресторана. Сначала назначьте другого владельца.",
      });
      return;
    }

    if (
      !window.confirm(
        `Деактивировать сотрудника ${staff.email}? Он сразу потеряет доступ к панели.`,
      )
    ) {
      return;
    }

    setNotice(null);
    updateMutation.mutate({ id: staff.id, isActive: false });
  }

  function startPasswordReset(staff: AdminStaffRow) {
    setNotice(null);
    setPasswordFor(staff);
    passwordForm.reset({ password: "" });
  }

  const busy =
    createMutation.isPending ||
    updateMutation.isPending ||
    passwordMutation.isPending;

  return (
    <AdminShell staffUser={staffUser} active="staff">
      <div>
        <p className="eyebrow">Tablehouse · Панель команды</p>
        <h1 className="mt-2 font-heading text-3xl text-foreground sm:text-4xl">
          Сотрудники
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-secondary">
          Роли определяют доступ к разделам панели. Изменения применяются сразу:
          роль проверяется по базе данных при каждом запросе.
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

      {staffQuery.isPending && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_0.65fr]" role="status">
          <div className="h-80 animate-pulse rounded-lg border border-border bg-white" />
          <div className="h-72 animate-pulse rounded-lg border border-border bg-white" />
          <span className="sr-only">Загружаем сотрудников…</span>
        </div>
      )}

      {staffQuery.isError && (
        <div className="notice notice-error mt-6" role="alert">
          <p>Не удалось загрузить список сотрудников.</p>
          <button
            type="button"
            className="mt-2 font-semibold underline underline-offset-4"
            onClick={() => void staffQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {staffQuery.data && (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_0.65fr] lg:gap-8">
          <section className="panel p-4 sm:p-5" aria-labelledby="staff-list-title">
            <div className="border-b border-border pb-4">
              <p className="eyebrow">Команда ресторана</p>
              <h2 id="staff-list-title" className="mt-1 font-heading text-2xl">
                Список сотрудников
              </h2>
            </div>

            <ul className="divide-y divide-border">
              {staffQuery.data.map((staff) => {
                const isSelf = staff.id === staffUser.id;
                const rowBusy = busy || pendingId === staff.id;

                return (
                  <li key={staff.id} className="py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {staff.email}
                          {isSelf && (
                            <span className="ml-2 text-xs text-secondary">
                              (вы)
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-secondary">
                          {STAFF_ROLE_LABELS[staff.role]} ·{" "}
                          {staff.isActive ? "активен" : "деактивирован"} · с{" "}
                          {formatDate(staff.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`status-label ${staff.isActive ? "status-confirmed" : "status-cancelled"}`}
                      >
                        {staff.isActive ? "Доступ открыт" : "Доступ закрыт"}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      <label className="w-44">
                        <span className="field-label">Роль</span>
                        <select
                          className="field-control"
                          value={staff.role}
                          disabled={rowBusy || staff.isLastOwner}
                          title={
                            staff.isLastOwner
                              ? "Нельзя понизить последнего владельца"
                              : undefined
                          }
                          onChange={(event) =>
                            changeRole(staff, event.currentTarget.value as StaffRole)
                          }
                        >
                          {STAFF_ROLES.map((role) => (
                            <option key={role} value={role}>
                              {STAFF_ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                          disabled={rowBusy}
                          onClick={() => toggleActive(staff)}
                        >
                          {staff.isActive ? "Деактивировать" : "Активировать"}
                        </button>
                        <button
                          type="button"
                          className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                          disabled={rowBusy}
                          onClick={() => startPasswordReset(staff)}
                        >
                          Сменить пароль
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel h-fit p-4 sm:p-5" aria-labelledby="staff-create-title">
            <div className="border-b border-border pb-4">
              <p className="eyebrow">Новый доступ</p>
              <h2 id="staff-create-title" className="mt-1 font-heading text-2xl">
                Добавить сотрудника
              </h2>
            </div>

            <form
              onSubmit={submitCreate}
              noValidate
              className="mt-4 rounded-md border border-border bg-surface-subtle p-4"
            >
              <div className="flex flex-col gap-3">
                <label>
                  <span className="field-label">Email</span>
                  <input
                    type="email"
                    autoComplete="off"
                    className="field-control"
                    aria-invalid={Boolean(createForm.formState.errors.email)}
                    {...createForm.register("email")}
                  />
                  {createForm.formState.errors.email && (
                    <p className="mt-1 text-sm text-red-700" role="alert">
                      {createForm.formState.errors.email.message}
                    </p>
                  )}
                </label>

                <label>
                  <span className="field-label">Пароль</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field-control"
                    aria-invalid={Boolean(createForm.formState.errors.password)}
                    {...createForm.register("password")}
                  />
                  {createForm.formState.errors.password && (
                    <p className="mt-1 text-sm text-red-700" role="alert">
                      {createForm.formState.errors.password.message}
                    </p>
                  )}
                  <span className="mt-1 block text-xs text-secondary">
                    Минимум 12 символов.
                  </span>
                </label>

                <label>
                  <span className="field-label">Роль</span>
                  <select
                    className="field-control"
                    {...createForm.register("role")}
                  >
                    {STAFF_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {STAFF_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs text-secondary">
                    {STAFF_ROLE_DESCRIPTIONS[createRole]}
                  </span>
                </label>
              </div>

              <button
                type="submit"
                className="button-primary mt-4 min-h-9 px-3 py-1.5 text-xs"
                disabled={busy}
              >
                {createMutation.isPending ? "Создаём…" : "Добавить сотрудника"}
              </button>
            </form>

            {passwordFor && (
              <form
                onSubmit={submitPassword}
                noValidate
                className="mt-4 rounded-md border border-border bg-surface-subtle p-4"
              >
                <p className="text-sm font-semibold">
                  Новый пароль для {passwordFor.email}
                </p>
                <label className="mt-3 block">
                  <span className="field-label">Пароль</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field-control"
                    aria-invalid={Boolean(
                      passwordForm.formState.errors.password,
                    )}
                    {...passwordForm.register("password")}
                  />
                  {passwordForm.formState.errors.password && (
                    <p className="mt-1 text-sm text-red-700" role="alert">
                      {passwordForm.formState.errors.password.message}
                    </p>
                  )}
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className="button-primary min-h-9 px-3 py-1.5 text-xs"
                    disabled={passwordMutation.isPending}
                  >
                    {passwordMutation.isPending
                      ? "Сохраняем…"
                      : "Сохранить пароль"}
                  </button>
                  <button
                    type="button"
                    className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                    disabled={passwordMutation.isPending}
                    onClick={() => {
                      setPasswordFor(null);
                      passwordForm.reset({ password: "" });
                    }}
                  >
                    Отмена
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </AdminShell>
  );
}
