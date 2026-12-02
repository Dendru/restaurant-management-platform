import Head from "next/head";
import type { GetServerSideProps } from "next";
import { BookingForm } from "@/features/reservations/booking-form";
import type { PublicRestaurantProfile } from "@/server/services/restaurant-profile";

interface HomeProps {
  restaurant: PublicRestaurantProfile | null;
}

export const getServerSideProps: GetServerSideProps<HomeProps> = async () => {
  try {
    const { getPublicRestaurantProfile } =
      await import("@/server/services/restaurant-profile");
    return { props: { restaurant: await getPublicRestaurantProfile() } };
  } catch {
    return { props: { restaurant: null } };
  }
};

export default function Home({ restaurant }: HomeProps) {
  return (
    <>
      <Head>
        <title>
          {restaurant
            ? `${restaurant.name} — бронирование столика`
            : "Tablehouse — бронирование"}
        </title>
        <meta
          name="description"
          content="Выберите дату и время, чтобы отправить заявку на бронирование столика в Tablehouse."
        />
      </Head>
      <main className="min-h-screen bg-background text-foreground">
        <header className="border-b border-border bg-background">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8 lg:px-12">
            <a
              href="#top"
              className="flex items-center gap-3"
              aria-label="Tablehouse, начало страницы"
            >
              <span
                className="flex size-9 items-center justify-center bg-primary font-serif text-lg text-white"
                aria-hidden="true"
              >
                T
              </span>
              <span className="font-serif text-xl">Tablehouse</span>
            </a>
            <a
              href="#booking"
              className="text-sm font-medium text-foreground underline decoration-primary decoration-2 underline-offset-4"
            >
              Забронировать
            </a>
          </div>
        </header>

        <div
          id="top"
          className="mx-auto grid min-h-[calc(100vh-73px)] max-w-7xl content-start gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[0.82fr_1.18fr] lg:items-start lg:gap-16 lg:px-12 lg:py-16"
        >
          <section
            className="relative overflow-hidden border-l-2 border-primary pl-5 sm:pl-7 lg:sticky lg:top-12 lg:border-l-0 lg:pl-0"
            aria-labelledby="restaurant-title"
          >
            <p className="eyebrow">Ресторан · бронирование столика</p>
            <h1
              id="restaurant-title"
              className="mt-4 max-w-xl font-serif text-4xl leading-[1.08] text-foreground sm:text-5xl lg:text-6xl"
            >
              {restaurant?.name ?? "Tablehouse"}
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-secondary sm:text-lg sm:leading-8">
              Выберите удобное время и отправьте заявку. Сотрудник ресторана
              подтвердит её отдельно.
            </p>

            {restaurant && (
              <dl className="mt-8 grid max-w-md grid-cols-2 border-y border-border py-5">
                <div>
                  <dt className="text-xs font-medium uppercase text-secondary">
                    Часы работы
                  </dt>
                  <dd className="mt-2 font-serif text-xl text-foreground">
                    {restaurant.openTime}–{restaurant.closeTime}
                  </dd>
                </div>
                <div className="border-l border-border pl-5">
                  <dt className="text-xs font-medium uppercase text-secondary">
                    Гости
                  </dt>
                  <dd className="mt-2 font-serif text-xl text-foreground">
                    1–{restaurant.maxPartySize} человек
                  </dd>
                </div>
              </dl>
            )}

            <div className="mt-8 hidden max-w-md items-start gap-3 text-sm leading-6 text-secondary lg:flex">
              <span
                className="mt-2 size-2 shrink-0 rounded-full bg-primary"
                aria-hidden="true"
              />
              <p>
                Отправка заявки не означает подтверждение брони. Дождитесь
                ответа ресторана.
              </p>
            </div>
          </section>

          <div id="booking" className="scroll-mt-6">
            <BookingForm restaurant={restaurant} />
          </div>
        </div>

        <footer className="border-t border-border px-5 py-5 text-center text-xs text-secondary sm:px-8">
          Tablehouse · Заявка ожидает подтверждения ресторана
        </footer>
      </main>
    </>
  );
}
