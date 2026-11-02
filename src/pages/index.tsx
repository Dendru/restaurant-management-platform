import Head from "next/head";

export default function Home() {
  return (
    <>
      <Head>
        <title>Tablehouse — управление бронированиями</title>
        <meta
          name="description"
          content="Учебная SaaS-платформа для приёма бронирований, управления столами и контроля загрузки зала."
        />
      </Head>
      <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center gap-8 px-6 py-16">
        <p className="text-sm font-medium tracking-[0.16em] text-primary uppercase">
          Restaurant Management Platform
        </p>
        <div className="space-y-4">
          <h1 className="text-4xl font-semibold tracking-tight text-foreground">
            Tablehouse
          </h1>
          <p className="max-w-xl text-lg leading-8 text-secondary">
            Платформа для приёма бронирований, управления столами и контроля
            загрузки зала. Сейчас собран каркас приложения. Публичный мастер
            бронирования и административная панель появятся на следующих этапах.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-white px-5 py-4 text-sm text-secondary">
          Этап 0 завершён: Next.js Pages Router, TypeScript, Tailwind CSS и
          Vitest готовы к разработке.
        </div>
      </main>
    </>
  );
}
