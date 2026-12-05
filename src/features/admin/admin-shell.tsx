import { useMutation, useQueryClient } from "@tanstack/react-query";
import Head from "next/head";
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

const pageTitles: Record<AdminShellProps["active"], string> = {
  dashboard: "Обзор",
  reservations: "Бронирования",
  floor: "Зал и столы",
  analytics: "Аналитика",
  settings: "Настройки",
  staff: "Сотрудники",
};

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
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <Head>
        <title>{`${pageTitles[active]} — Tablehouse`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <aside className="admin-sidebar relative hidden min-h-screen flex-col border-r border-white/10 lg:flex">
        <div className="px-6 pb-6 pt-7">
          <Link
            href="/admin"
            className="flex items-center gap-3"
            aria-label="Tablehouse admin home"
          >
            <span
              className="flex size-10 shrink-0 items-center justify-center rounded-md border border-champagne/45 bg-white/5 font-heading text-lg font-bold text-champagne"
              aria-hidden="true"
            >
              T
            </span>
            <span className="min-w-0">
              <span className="block font-heading text-xl leading-tight text-[#f7f4ee]">
                Tablehouse
              </span>
              <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8f98a7]">
                Restaurant desk
              </span>
            </span>
          </Link>
        </div>

        <div className="mx-6 h-px bg-white/10" />

        <nav
          className="flex-1 px-3 py-5"
          aria-label="Административная навигация"
        >
          <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#8f98a7]">
            Управление
          </p>
          <div className="space-y-1">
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
          </div>
        </nav>

        <div className="border-t border-white/10 p-3">
          {staffUser.isDemo && (
            <div className="mb-3 rounded-md border border-champagne/25 bg-champagne/10 px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-champagne">
                Демо-доступ
              </p>
              <p className="mt-1 text-xs leading-5 text-[#b9c0cb]">
                Только просмотр. Изменения отключены на сервере.
              </p>
            </div>
          )}
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <p className="truncate text-sm font-medium text-[#e9e8e5]">
              {staffUser.email}
            </p>
            <p className="mt-0.5 text-xs text-[#9da5b2]">
              {STAFF_ROLE_LABELS[staffUser.role]}
            </p>
            <button
              className="button-on-dark mt-3 min-h-9 w-full px-3 py-1.5 text-xs"
              type="button"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              {logoutMutation.isPending ? "Выходим…" : "Выйти"}
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="admin-sidebar border-b border-white/10 lg:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <Link
              href="/admin"
              className="flex min-w-0 items-center gap-2.5"
              aria-label="Tablehouse admin home"
            >
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-md border border-champagne/45 bg-white/5 font-heading text-base font-bold text-champagne"
                aria-hidden="true"
              >
                T
              </span>
              <span className="min-w-0">
                <span className="block truncate font-heading text-lg leading-tight text-[#f7f4ee]">
                  Tablehouse
                </span>
                <span className="block truncate text-[10px] text-[#9da5b2]">
                  {staffUser.email}
                </span>
              </span>
            </Link>
            <button
              className="button-on-dark min-h-9 shrink-0 px-3 py-1.5 text-xs"
              type="button"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              {logoutMutation.isPending ? "Выходим…" : "Выйти"}
            </button>
          </div>
          <nav
            className="flex flex-wrap gap-1.5 px-3 pb-3"
            aria-label="Административная навигация"
          >
            {visibleNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active === item.active ? "page" : undefined}
                className={`admin-nav-link min-h-9 px-3 py-1.5 text-xs ${active === item.active ? "admin-nav-link-active" : ""}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          {staffUser.isDemo && (
            <div className="border-t border-champagne/20 bg-champagne/10 px-4 py-2 text-xs leading-5 text-champagne-light">
              Демо-режим: данные доступны только для просмотра.
            </div>
          )}
        </header>

        {staffUser.isDemo && (
          <div className="hidden border-b border-[#e2d5bf] bg-champagne-soft px-6 py-2.5 text-xs leading-5 text-[#5d4a2c] lg:block lg:px-10">
            Демонстрационный режим: данные доступны только для просмотра.
            Изменения отключены на сервере.
          </div>
        )}

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
          {logoutMutation.isError && (
            <p className="notice notice-error mb-5" role="alert">
              Не удалось завершить сеанс. Повторите попытку.
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
