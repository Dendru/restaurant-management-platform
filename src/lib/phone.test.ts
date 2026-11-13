import { describe, expect, it } from "vitest";
import { normalizePhoneNumber } from "@/lib/phone";

describe("normalizePhoneNumber", () => {
  it("converts Russian numbers to a single E.164 representation", () => {
    expect(normalizePhoneNumber("+7 916 123-45-67")).toBe("+79161234567");
    expect(normalizePhoneNumber("8 (916) 123-45-67")).toBe("+79161234567");
    expect(normalizePhoneNumber("79161234567")).toBe("+79161234567");
    expect(normalizePhoneNumber("  +79161234567  ")).toBe("+79161234567");
  });

  it("keeps international numbers in E.164 as well", () => {
    expect(normalizePhoneNumber("+49 30 12345678")).toBe("+493012345678");
  });

  it("returns null for values that are not valid phone numbers", () => {
    expect(normalizePhoneNumber("")).toBeNull();
    expect(normalizePhoneNumber("not a phone")).toBeNull();
    expect(normalizePhoneNumber("12345")).toBeNull();
  });
});
