import "@/styles/globals.css";
import { QueryClientProvider } from "@tanstack/react-query";
import type { AppProps } from "next/app";
import { Inter, Manrope } from "next/font/google";
import { useState } from "react";
import { createQueryClient } from "@/lib/query-client";

const sans = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
});

const heading = Manrope({
  subsets: ["latin", "cyrillic"],
  variable: "--font-manrope",
  display: "swap",
});

export default function App({ Component, pageProps }: AppProps) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <div className={`${sans.variable} ${heading.variable} font-sans`}>
        <Component {...pageProps} />
      </div>
    </QueryClientProvider>
  );
}
