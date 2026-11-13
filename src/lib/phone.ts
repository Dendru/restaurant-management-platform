import { parsePhoneNumberFromString } from "libphonenumber-js";

export const DEFAULT_PHONE_COUNTRY = "RU";

/**
 * Normalizes a phone number entered by a guest to the E.164 format
 * (for example "+79161234567"). Returns null when the value is not a
 * valid phone number. Every place that stores Customer.normalizedPhone
 * must go through this helper so that lookups and uniqueness checks agree.
 */
export function normalizePhoneNumber(value: string): string | null {
  const parsed = parsePhoneNumberFromString(
    value.trim(),
    DEFAULT_PHONE_COUNTRY,
  );

  return parsed?.isValid() ? parsed.number : null;
}
