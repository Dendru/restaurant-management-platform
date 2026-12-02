import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import Home from "@/pages/index";

describe("stage 0 smoke", () => {
  it("renders the restaurant name and opening hours from server props", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <Home
          restaurant={{
            name: "Tablehouse",
            openTime: "10:00",
            closeTime: "23:00",
            timezone: "Europe/Moscow",
            maxPartySize: 12,
          }}
        />
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole("heading", { name: "Tablehouse" }),
    ).toBeInTheDocument();
    expect(screen.getByText("10:00–23:00")).toBeInTheDocument();
  });
});
