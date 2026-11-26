import { describe, expect, it } from "vitest";
import {
  describeDemoResetPlan,
  evaluateDemoResetSafety,
  type DemoResetCounts,
  type DemoResetSnapshot,
} from "@/server/demo/reset-guard";

const demoEmail = "demo@tablehouse.test";
const emptyCounts: DemoResetCounts = {
  reservations: 0,
  customers: 0,
  tables: 0,
  zones: 0,
};

function snapshot(
  overrides: Partial<DemoResetSnapshot> = {},
): DemoResetSnapshot {
  return {
    staff: [{ email: demoEmail, isDemo: true }],
    counts: emptyCounts,
    ...overrides,
  };
}

describe("demo reset safety", () => {
  it("refuses a database that contains a normal staff account", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({
        staff: [
          { email: demoEmail, isDemo: true },
          { email: "owner@restaurant.test", isDemo: false },
        ],
        counts: { ...emptyCounts, reservations: 12 },
      }),
      demoEmail,
    );

    expect(plan.allowed).toBe(false);
    expect(plan.mode).toBe("refuse");
    expect(plan.reason).toMatch(/non-demo staff/);
    expect(plan.nonDemoStaffCount).toBe(1);
  });

  it("refuses demo accounts that do not use the configured email", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({
        staff: [{ email: "someone-else@tablehouse.test", isDemo: true }],
      }),
      demoEmail,
    );

    expect(plan.allowed).toBe(false);
    expect(plan.mode).toBe("refuse");
    expect(plan.reason).toMatch(/do not use demo@tablehouse\.test/);
  });

  it("refuses to clear rows when there is no demo account", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({
        staff: [],
        counts: { ...emptyCounts, customers: 1 },
      }),
      demoEmail,
    );

    expect(plan.allowed).toBe(false);
    expect(plan.mode).toBe("refuse");
    expect(plan.reason).toMatch(/no demo account/);
  });

  it("initializes a completely empty database without deleting anything", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({ staff: [], counts: emptyCounts }),
      demoEmail,
    );

    expect(plan.allowed).toBe(true);
    expect(plan.mode).toBe("initialize");
  });

  it("allows a reset when only the canonical demo account exists", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({
        counts: { reservations: 30, customers: 12, tables: 18, zones: 3 },
      }),
      demoEmail,
    );

    expect(plan.allowed).toBe(true);
    expect(plan.mode).toBe("reset");
    expect(plan.counts).toEqual({
      reservations: 30,
      customers: 12,
      tables: 18,
      zones: 3,
    });
  });

  it("refuses more than one demo account", () => {
    const plan = evaluateDemoResetSafety(
      snapshot({
        staff: [
          { email: demoEmail, isDemo: true },
          { email: demoEmail, isDemo: true },
        ],
      }),
      demoEmail,
    );

    expect(plan.allowed).toBe(false);
    expect(plan.reason).toMatch(/more than one demo staff account/);
  });

  it("describes both the plan and a refusal without leaking secrets", () => {
    const allowed = evaluateDemoResetSafety(
      snapshot({
        counts: { reservations: 3, customers: 2, tables: 18, zones: 3 },
      }),
      demoEmail,
    );
    const allowedLines = describeDemoResetPlan(allowed);

    expect(allowedLines.join("\n")).toContain("3 reservations");
    expect(allowedLines.join("\n")).toContain("restore the canonical demo data");
    expect(allowedLines.join("\n")).not.toMatch(/postgresql:\/\//);

    const refused = evaluateDemoResetSafety(
      snapshot({
        staff: [{ email: "owner@restaurant.test", isDemo: false }],
      }),
      demoEmail,
    );
    const refusedLines = describeDemoResetPlan(refused);

    expect(refusedLines.join("\n")).toContain("Refused:");
    expect(refusedLines.join("\n")).toContain("non-demo staff");
  });
});
