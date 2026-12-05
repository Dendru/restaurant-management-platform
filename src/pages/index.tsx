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
        <header className="bg-midnight text-[#e9e8e5]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-10">
            <a
              href="#top"
              className="flex min-w-0 items-center gap-3"
              aria-label="Tablehouse, начало страницы"
            >
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-md border border-champagne/50 bg-white/5 font-heading text-lg font-bold text-champagne"
                aria-hidden="true"
              >
                T
              </span>
              <span className="min-w-0">
                <span className="block truncate font-heading text-xl leading-tight text-[#f7f4ee]">
                  Tablehouse
                </span>
                <span className="hidden text-[10px] uppercase tracking-[0.16em] text-[#9da5b2] sm:block">
                  Restaurant reservations
                </span>
              </span>
            </a>
            <a
              href="#booking"
              className="inline-flex min-h-9 shrink-0 items-center rounded-md border border-champagne/40 px-3.5 text-xs font-semibold text-champagne-light transition-colors hover:bg-white/5 hover:text-white sm:text-sm"
            >
              Забронировать
            </a>
          </div>
        </header>

        <div
          id="top"
          className="mx-auto grid max-w-7xl content-start gap-8 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[0.86fr_1.14fr] lg:items-start lg:gap-14 lg:px-10 lg:py-16"
        >
          <section
            className="relative lg:sticky lg:top-10"
            aria-labelledby="restaurant-title"
          >
            <p className="eyebrow">Ресторан · бронирование столика</p>
            <h1
              id="restaurant-title"
              className="mt-4 max-w-xl font-heading text-4xl leading-[1.04] text-foreground sm:text-5xl lg:text-6xl"
            >
              {restaurant?.name ?? "Tablehouse"}
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-secondary sm:text-lg sm:leading-8">
              Выберите удобное время и отправьте заявку. Сотрудник ресторана
              подтвердит её отдельно.
            </p>

            {restaurant && (
              <div className="mt-8 max-w-md overflow-hidden rounded-lg bg-graphite text-[#e9e8e5] shadow-[0_20px_44px_-30px_rgb(17_24_39_/_75%)]">
                <div className="h-1 bg-champagne/80" />
                <div className="px-5 py-5 sm:px-6">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-champagne-light">
                    Детали визита
                  </p>
                  <dl className="mt-4 grid grid-cols-2 gap-5">
                    <div>
                      <dt className="text-xs text-[#a5abb5]">Часы работы</dt>
                      <dd className="mt-1.5 font-heading text-xl text-[#f7f4ee]">
                        {restaurant.openTime}–{restaurant.closeTime}
                      </dd>
                    </div>
                    <div className="border-l border-white/10 pl-5">
                      <dt className="text-xs text-[#a5abb5]">Гости</dt>
                      <dd className="mt-1.5 font-heading text-xl text-[#f7f4ee]">
                        1–{restaurant.maxPartySize} человек
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-5 border-t border-white/10 pt-4 text-xs leading-5 text-[#a5abb5]">
                    Отправка заявки не означает подтверждение брони. Дождитесь
                    ответа ресторана.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-8 hidden max-w-md items-start gap-3 text-sm leading-6 text-secondary lg:flex">
              <span
                className="mt-2 size-2 shrink-0 rounded-full bg-primary-strong"
                aria-hidden="true"
              />
              <p>
                Нажимая «Отправить заявку», вы оставляете контакты только для
                связи по этому бронированию.
              </p>
            </div>
          </section>

          <div id="booking" className="scroll-mt-6">
            <BookingForm restaurant={restaurant} />
          </div>
        </div>

        <footer className="border-t border-white/10 bg-midnight px-5 py-5 text-center text-xs text-[#a5abb5] sm:px-8">
          Tablehouse · Заявка ожидает подтверждения ресторана
        </footer>
      </main>
    </>
  );
}
