import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/router";
import type { ReactNode } from "react";
import {
  roleHasPermission,
  STAFF_ROLE_LABELS,
  type AdminPermission,
} from "@/lib/staff-roles";
import { logoutStaff } from "@/services/auth";
import type { AuthenticatedStaff } from "@/services/auth";

interface AdminShellProps {
  staffUser: AuthenticatedStaff;
  active:
    | "dashboard"
    | "reservations"
    | "floor"
    | "analytics"
    | "settings"
    | "staff";
  children: ReactNode;
}

interface ShellNavItem {
  href: string;
  label: string;
  active: AdminShellProps["active"];
  permission: AdminPermission;
}

const navItems: ShellNavItem[] = [
  {
    href: "/admin",
    label: "Обзор",
    active: "dashboard",
    permission: "reservations",
  },
  {
    href: "/admin/reservations",
    label: "Бронирования",
    active: "reservations",
    permission: "reservations",
  },
  {
    href: "/admin/floor",
    label: "Зал и столы",
    active: "floor",
    permission: "floor",
  },
  {
    href: "/admin/analytics",
    label: "Аналитика",
    active: "analytics",
    permission: "analytics",
  },
  {
    href: "/admin/settings",
    label: "Настройки",
    active: "settings",
    permission: "settings",
  },
  {
    href: "/admin/staff",
    label: "Сотрудники",
    active: "staff",
    permission: "staff",
  },
];

export function AdminShell({ staffUser, active, children }: AdminShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logoutMutation = useMutation({
    mutationFn: logoutStaff,
    onSuccess: async () => {
      queryClient.clear();
      await router.replace("/admin/login");
    },
  });

  const visibleNavItems = navItems.filter((item) =>
    roleHasPermission(staffUser.role, item.permission),
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8 lg:px-12">
          <Link
            href="/admin"
            className="flex items-center gap-3"
            aria-label="Tablehouse admin home"
          >
            <span
              className="flex size-9 items-center justify-center bg-primary font-serif text-lg text-white"
              aria-hidden="true"
            >
              T
            </span>
            <span className="font-serif text-xl">Tablehouse</span>
          </Link>

          <nav
            className="order-3 flex w-full flex-wrap items-center gap-5 sm:order-2 sm:w-auto"
            aria-label="Административная навигация"
          >
            {visibleNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active === item.active ? "page" : undefined}
                className={`admin-nav-link ${active === item.active ? "admin-nav-link-active" : ""}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="order-2 flex items-center gap-3 sm:order-3">
            {staffUser.isDemo && (
              <span className="border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                Демо
              </span>
            )}
            <span className="hidden max-w-52 truncate text-right text-sm leading-tight text-secondary md:block">
              {staffUser.email}
              <span className="block text-xs text-secondary/80">
                {STAFF_ROLE_LABELS[staffUser.role]}
              </span>
            </span>
            <button
              className="button-secondary min-h-9 px-3 py-1.5 text-xs"
              type="button"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              {logoutMutation.isPending ? "Выходим…" : "Выйти"}
            </button>
          </div>
        </div>
        {staffUser.isDemo && (
          <div className="border-t border-amber-200 bg-amber-50">
            <div className="mx-auto max-w-7xl px-5 py-2.5 text-xs leading-5 text-amber-900 sm:px-8 lg:px-12">
              Демонстрационный режим: данные доступны только для просмотра,
              изменения отключены на сервере.
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
        {logoutMutation.isError && (
          <p
            className="mb-5 border-l-2 border-red-700 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            Не удалось завершить сеанс. Повторите попытку.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
