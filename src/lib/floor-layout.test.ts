import { describe, expect, it } from "vitest";
import {
  FLOOR_PLAN_GAP,
  FLOOR_PLAN_MARGIN,
  FLOOR_TABLE_DEFAULT_SIZE,
  defaultGridTablePosition,
} from "@/lib/floor-layout";

const step = FLOOR_TABLE_DEFAULT_SIZE + FLOOR_PLAN_GAP;

describe("defaultGridTablePosition", () => {
  it("places the first four tables in the first row", () => {
    expect(defaultGridTablePosition(0)).toEqual({
      posX: FLOOR_PLAN_MARGIN,
      posY: FLOOR_PLAN_MARGIN,
    });
    expect(defaultGridTablePosition(3)).toEqual({
      posX: FLOOR_PLAN_MARGIN + 3 * step,
      posY: FLOOR_PLAN_MARGIN,
    });
  });

  it("starts a new row after four tables", () => {
    expect(defaultGridTablePosition(4)).toEqual({
      posX: FLOOR_PLAN_MARGIN,
      posY: FLOOR_PLAN_MARGIN + step,
    });
    expect(defaultGridTablePosition(5)).toEqual({
      posX: FLOOR_PLAN_MARGIN + step,
      posY: FLOOR_PLAN_MARGIN + step,
    });
  });

  it("normalises negative indexes and invalid column counts", () => {
    expect(defaultGridTablePosition(-3)).toEqual({
      posX: FLOOR_PLAN_MARGIN,
      posY: FLOOR_PLAN_MARGIN,
    });
    expect(defaultGridTablePosition(2, 0).posX).toBe(FLOOR_PLAN_MARGIN);
  });
});
