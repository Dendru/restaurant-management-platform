import Head from "next/head";
import Link from "next/link";
import type { GetServerSideProps } from "next";
import { LoginForm } from "@/features/auth/login-form";
import { isDemoLoginAvailable } from "@/server/auth/demo";
import { safeAdminRedirect } from "@/server/auth/guards";
import { getCurrentStaffUser } from "@/server/auth/session";

interface LoginPageProps {
  redirectTo: string;
  demoLoginAvailable: boolean;
}

export const getServerSideProps: GetServerSideProps<LoginPageProps> = async (
  context,
) => {
  const redirectTo = safeAdminRedirect(context.query.returnTo);
  const demoLoginAvailable = isDemoLoginAvailable();

  try {
    const user = await getCurrentStaffUser(context.req, context.res);

    if (user) {
      return { redirect: { destination: redirectTo, permanent: false } };
    }
  } catch {
    return { props: { redirectTo, demoLoginAvailable } };
  }

  return { props: { redirectTo, demoLoginAvailable } };
};

export default function AdminLoginPage({
  redirectTo,
  demoLoginAvailable,
}: LoginPageProps) {
  return (
    <>
      <Head>
        <title>Вход сотрудников — Tablehouse</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <main className="grid min-h-screen bg-background text-foreground lg:grid-cols-[1.02fr_0.98fr]">
        <section className="admin-sidebar relative hidden overflow-hidden px-12 py-10 lg:flex lg:flex-col lg:justify-between xl:px-20">
          <Link
            href="/"
            className="flex w-fit items-center gap-3"
            aria-label="Tablehouse, публичная страница"
          >
            <span
              className="flex size-10 items-center justify-center rounded-md border border-champagne/50 bg-white/5 font-heading text-lg font-bold text-champagne"
              aria-hidden="true"
            >
              T
            </span>
            <span className="font-heading text-2xl text-[#f7f4ee]">
              Tablehouse
            </span>
          </Link>

          <div className="max-w-xl pb-10">
            <span
              className="block h-0.5 w-12 bg-champagne"
              aria-hidden="true"
            />
            <p className="eyebrow eyebrow-on-dark mt-6">
              Пространство команды
            </p>
            <h1 className="mt-5 font-heading text-5xl leading-[1.08] text-[#f7f4ee]">
              Добро пожаловать обратно
            </h1>
            <p className="mt-5 max-w-md text-lg leading-8 text-[#a5abb5]">
              Войдите с учётной записью сотрудника, чтобы продолжить работу с
              бронированиями, залом и аналитикой.
            </p>
          </div>

          <p className="text-xs text-[#8f98a7]">
            Tablehouse · Панель сотрудников
          </p>
        </section>

        <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
          <div className="w-full max-w-md">
            <Link
              href="/"
              className="mb-10 flex w-fit items-center gap-3 lg:hidden"
              aria-label="Tablehouse, публичная страница"
            >
              <span
                className="flex size-9 items-center justify-center rounded-md bg-graphite font-heading text-base font-bold text-champagne"
                aria-hidden="true"
              >
                T
              </span>
              <span className="font-heading text-xl">Tablehouse</span>
            </Link>
            <p className="eyebrow">Внутренний доступ</p>
            <h2 className="mt-3 font-heading text-4xl text-foreground">
              Вход сотрудника
            </h2>
            <p className="mt-3 text-sm leading-6 text-secondary">
              Используйте рабочие учётные данные Tablehouse.
            </p>
            <div className="panel mt-8 p-5 sm:p-8">
              <LoginForm
                redirectTo={redirectTo}
                demoLoginAvailable={demoLoginAvailable}
              />
            </div>
            <p className="mt-6 text-center text-xs text-secondary">
              Нет учётной записи? Обратитесь к администратору ресторана.
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
