import Head from "next/head";
import Link from "next/link";
import type { GetServerSideProps } from "next";
import { LoginForm } from "@/features/auth/login-form";
import { safeAdminRedirect } from "@/server/auth/guards";
import { getCurrentStaffUser } from "@/server/auth/session";

interface LoginPageProps {
  redirectTo: string;
}

export const getServerSideProps: GetServerSideProps<LoginPageProps> = async (
  context,
) => {
  const redirectTo = safeAdminRedirect(context.query.returnTo);

  try {
    const user = await getCurrentStaffUser(context.req, context.res);

    if (user) {
      return { redirect: { destination: redirectTo, permanent: false } };
    }
  } catch {
    return { props: { redirectTo } };
  }

  return { props: { redirectTo } };
};

export default function AdminLoginPage({ redirectTo }: LoginPageProps) {
  return (
    <>
      <Head>
        <title>Вход сотрудников — Tablehouse</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <main className="grid min-h-screen bg-background text-foreground lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative hidden overflow-hidden border-r border-border px-12 py-10 lg:flex lg:flex-col lg:justify-between xl:px-20">
          <Link
            href="/"
            className="flex w-fit items-center gap-3"
            aria-label="Tablehouse, публичная страница"
          >
            <span
              className="flex size-10 items-center justify-center bg-primary font-serif text-xl text-white"
              aria-hidden="true"
            >
              T
            </span>
            <span className="font-serif text-2xl">Tablehouse</span>
          </Link>
          <div className="max-w-xl pb-10">
            <p className="eyebrow">Пространство команды</p>
            <h1 className="mt-5 font-serif text-5xl leading-tight">
              Добро пожаловать обратно
            </h1>
            <p className="mt-5 max-w-md text-lg leading-8 text-secondary">
              Войдите с учётной записью сотрудника, чтобы продолжить работу.
            </p>
          </div>
          <p className="text-xs text-secondary">
            Tablehouse · Панель сотрудников
          </p>
        </section>

        <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-md">
            <Link
              href="/"
              className="mb-10 flex w-fit items-center gap-3 lg:hidden"
              aria-label="Tablehouse, публичная страница"
            >
              <span
                className="flex size-9 items-center justify-center bg-primary font-serif text-lg text-white"
                aria-hidden="true"
              >
                T
              </span>
              <span className="font-serif text-xl">Tablehouse</span>
            </Link>
            <p className="eyebrow">Внутренний доступ</p>
            <h2 className="mt-3 font-serif text-4xl">Вход сотрудника</h2>
            <p className="mt-3 text-sm leading-6 text-secondary">
              Используйте рабочие учётные данные Tablehouse.
            </p>
            <div className="mt-8 border border-border bg-white p-5 shadow-[0_16px_44px_rgb(26_26_26_/_5%)] sm:p-8">
              <LoginForm redirectTo={redirectTo} />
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
