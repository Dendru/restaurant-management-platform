import { describe, expect, it } from "vitest";
import { isDemoResetDryRun } from "@/server/demo/reset-args";

describe("demo reset dry-run detection", () => {
  it("recognises the direct script flag", () => {
    expect(isDemoResetDryRun(["--dry-run"], undefined)).toBe(true);
    expect(isDemoResetDryRun(["--help", "--dry-run"], undefined)).toBe(true);
  });

  it("recognises the npm config fallback", () => {
    // `npm run demo:reset -- --dry-run` is consumed by npm itself and arrives
    // as npm_config_dry_run instead of process.argv.
    expect(isDemoResetDryRun([], "true")).toBe(true);
    expect(isDemoResetDryRun([], "1")).toBe(true);
    expect(isDemoResetDryRun([], " TRUE ")).toBe(true);
  });

  it("performs a real reset only when neither signal is present", () => {
    expect(isDemoResetDryRun([], undefined)).toBe(false);
    expect(isDemoResetDryRun([], "")).toBe(false);
    expect(isDemoResetDryRun([], "false")).toBe(false);
    expect(isDemoResetDryRun([], "0")).toBe(false);
    expect(isDemoResetDryRun(["--help"], undefined)).toBe(false);
  });
});
