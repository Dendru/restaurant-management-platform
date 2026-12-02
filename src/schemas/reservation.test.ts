import { describe, expect, it } from "vitest";
import {
  availabilityQuerySchema,
  createReservationSchema,
} from "@/schemas/reservation";

describe("reservation schemas", () => {
  it("parses availability guest count from query parameters", () => {
    expect(
      availabilityQuerySchema.parse({ date: "2026-11-02", guests: "3" }),
    ).toEqual({ date: "2026-11-02", guests: 3 });
  });

  it("rejects invalid dates, non-integer guests, and extra fields", () => {
    expect(
      availabilityQuerySchema.safeParse({ date: "2026-02-30", guests: "2" })
        .success,
    ).toBe(false);
    expect(
      availabilityQuerySchema.safeParse({ date: "2026-11-02", guests: "1.5" })
        .success,
    ).toBe(false);
    expect(
      availabilityQuerySchema.safeParse({
        date: "2026-11-02",
        guests: "2",
        restaurantId: "private-id",
      }).success,
    ).toBe(false);
  });

  it("normalizes valid phones and trims guest input", () => {
    const parsed = createReservationSchema.parse({
      date: "2026-11-02",
      time: "18:30",
      guestCount: 2,
      customer: { name: "  Анна Смирнова  ", phone: "+7 (916) 123-45-67" },
      comment: "  У окна  ",
    });

    expect(parsed.customer).toEqual({
      name: "Анна Смирнова",
      phone: "+7 (916) 123-45-67",
      normalizedPhone: "+79161234567",
    });
    expect(parsed.comment).toBe("У окна");
  });

  it("rejects invalid phones, guest counts, times, and oversized comments", () => {
    const baseRequest = {
      date: "2026-11-02",
      time: "18:30",
      guestCount: 2,
      customer: { name: "Анна Смирнова", phone: "123" },
    };

    expect(createReservationSchema.safeParse(baseRequest).success).toBe(false);
    expect(
      createReservationSchema.safeParse({
        ...baseRequest,
        guestCount: 0,
        time: "25:30",
        comment: "x".repeat(501),
        customer: { ...baseRequest.customer, phone: "+7 916 123-45-67" },
      }).success,
    ).toBe(false);
  });

  it("caps the party size on both public endpoints", () => {
    expect(
      availabilityQuerySchema.safeParse({
        date: "2026-11-02",
        guests: "13",
      }).success,
    ).toBe(false);
    expect(
      availabilityQuerySchema.safeParse({
        date: "2026-11-02",
        guests: "1000000",
      }).success,
    ).toBe(false);
    expect(
      createReservationSchema.safeParse({
        date: "2026-11-02",
        time: "18:30",
        guestCount: 13,
        customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
      }).success,
    ).toBe(false);
  });
});
