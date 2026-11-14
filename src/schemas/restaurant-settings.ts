import { z } from "zod";

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const restaurantTimeSchema = z
  .string()
  .regex(timePattern, "Время должно быть в формате HH:mm");

export const restaurantTimezoneSchema = z
  .string()
  .trim()
  .min(1, "Укажите часовой пояс")
  .max(64, "Слишком длинное название часового пояса")
  .refine(isValidTimezone, "Укажите существующий часовой пояс IANA");

export const updateRestaurantSettingsSchema = z
  .object({
    openTime: restaurantTimeSchema,
    closeTime: restaurantTimeSchema,
    timezone: restaurantTimezoneSchema,
    slotIntervalMinutes: z
      .number()
      .int("Интервал должен быть целым числом минут")
      .min(5, "Интервал не может быть меньше 5 минут")
      .max(240, "Интервал не может быть больше 240 минут"),
    defaultDurationMinutes: z
      .number()
      .int("Длительность должна быть целым числом минут")
      .min(15, "Длительность не может быть меньше 15 минут")
      .max(720, "Длительность не может быть больше 720 минут"),
    isActive: z.boolean(),
  })
  .strict()
  .superRefine((settings, context) => {
    // Equal opening and closing times would be ambiguous: the scheduler treats
    // close <= open as an overnight shift, so equality would mean 24 hours.
    if (settings.openTime === settings.closeTime) {
      context.addIssue({
        code: "custom",
        path: ["closeTime"],
        message: "Время открытия и закрытия не должно совпадать",
      });
      return;
    }

    const opening = timeToMinutes(settings.openTime);
    const closing = timeToMinutes(settings.closeTime);
    // Mirror getDailyTimeWindows: a closing time that is not later than the
    // opening time means the shift ends after midnight.
    const operatingMinutes =
      (closing <= opening ? closing + 24 * 60 : closing) - opening;

    // At offset 0 the visit must already fit into the operating window,
    // otherwise availability generation would return no slots at all.
    if (settings.defaultDurationMinutes > operatingMinutes) {
      context.addIssue({
        code: "custom",
        path: ["defaultDurationMinutes"],
        message: `Длительность визита не должна превышать рабочее окно ресторана (${operatingMinutes} мин)`,
      });
    }
  });

export type UpdateRestaurantSettingsInput = z.infer<
  typeof updateRestaurantSettingsSchema
>;