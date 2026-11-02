import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "@/pages/index";

describe("stage 0 smoke", () => {
  it("renders the public landing heading", () => {
    render(<Home />);

    expect(
      screen.getByRole("heading", { name: "Tablehouse" }),
    ).toBeInTheDocument();
  });
});
