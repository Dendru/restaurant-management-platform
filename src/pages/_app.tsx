import "@/styles/globals.css";
import { QueryClientProvider } from "@tanstack/react-query";
import type { AppProps } from "next/app";
import { Inter, Playfair_Display } from "next/font/google";
import { useState } from "react";
import { createQueryClient } from "@/lib/query-client";

const sans = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
});

const serif = Playfair_Display({
  subsets: ["latin", "cyrillic"],
  variable: "--font-playfair",
});

export default function App({ Component, pageProps }: AppProps) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <div className={`${sans.variable} ${serif.variable} font-sans`}>
        <Component {...pageProps} />
      </div>
    </QueryClientProvider>
  );
}
