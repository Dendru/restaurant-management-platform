/**
 * Safety rules for the demo reset workflow.
 *
 * The reset is destructive by design: it removes every reservation, guest,
 * table and zone from the demo database so the next visitor sees the canonical
 * demo state. These rules decide whether that is safe, using only facts read
 * from the database, and are shared by the CLI and the seed script so the two
 * can never disagree.
 */

export interface DemoResetStaffSnapshot {
  email: string;
  isDemo: boolean;
}

export interface DemoResetCounts {
  reservations: number;
  customers: number;
  tables: number;
  zones: number;
}

export interface DemoResetSnapshot {
  staff: readonly DemoResetStaffSnapshot[];
  counts: DemoResetCounts;
}

export type DemoResetMode = "reset" | "initialize" | "refuse";

export interface DemoResetPlan {
  allowed: boolean;
  mode: DemoResetMode;
  reason?: string;
  demoStaffEmail: string;
  demoStaffCount: number;
  nonDemoStaffCount: number;
  counts: DemoResetCounts;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * A reset is only allowed on a database that is unambiguously a demo database:
 *
 * - it must not contain any non-demo staff account, because those are real
 *   people and clearing their data would be a production incident;
 * - every demo account must use the configured demo email, so a stray demo
 *   flag cannot hide a second account;
 * - an empty database may be initialized, but a database with rows and no
 *   demo account is refused rather than cleared.
 *
 * The environment-level checks (`DEMO_MODE_ENABLED` plus the database name in
 * `DATABASE_URL`) run before these rules and are the first line of defence.
 */
export function evaluateDemoResetSafety(
  snapshot: DemoResetSnapshot,
  demoStaffEmail: string,
): DemoResetPlan {
  const expectedEmail = normalizeEmail(demoStaffEmail);
  const demoStaff = snapshot.staff.filter((member) => member.isDemo);
  const nonDemoStaff = snapshot.staff.filter((member) => !member.isDemo);
  const counts = { ...snapshot.counts };

  const base = {
    demoStaffEmail: expectedEmail,
    demoStaffCount: demoStaff.length,
    nonDemoStaffCount: nonDemoStaff.length,
    counts,
  };

  if (nonDemoStaff.length > 0) {
    return {
      ...base,
      allowed: false,
      mode: "refuse",
      reason:
        "the database contains non-demo staff accounts; a demo reset must never clear a normal database",
    };
  }

  const unexpectedDemoStaff = demoStaff.filter(
    (member) => normalizeEmail(member.email) !== expectedEmail,
  );

  if (unexpectedDemoStaff.length > 0) {
    return {
      ...base,
      allowed: false,
      mode: "refuse",
      reason: `the database contains demo staff accounts that do not use ${expectedEmail}`,
    };
  }

  if (demoStaff.length === 0) {
    const hasData =
      counts.reservations > 0 ||
      counts.customers > 0 ||
      counts.tables > 0 ||
      counts.zones > 0;

    if (hasData) {
      return {
        ...base,
        allowed: false,
        mode: "refuse",
        reason:
          "the database contains rows but no demo account; refusing to clear data that may be real",
      };
    }

    return { ...base, allowed: true, mode: "initialize" };
  }

  if (demoStaff.length > 1) {
    return {
      ...base,
      allowed: false,
      mode: "refuse",
      reason: "the database contains more than one demo staff account",
    };
  }

  return { ...base, allowed: true, mode: "reset" };
}

/**
 * Human-readable plan for `npm run demo:reset -- --dry-run`. It never contains
 * connection strings or passwords.
 */
export function describeDemoResetPlan(plan: DemoResetPlan): string[] {
  const lines = [
    `Demo account: ${plan.demoStaffEmail}`,
    `Demo staff accounts: ${plan.demoStaffCount}`,
    `Non-demo staff accounts: ${plan.nonDemoStaffCount}`,
    `Rows that would be cleared: ${plan.counts.reservations} reservations, ` +
      `${plan.counts.customers} guests, ${plan.counts.tables} tables, ` +
      `${plan.counts.zones} zones`,
  ];

  if (!plan.allowed) {
    lines.push(`Refused: ${plan.reason}.`);
    return lines;
  }

  lines.push(
    plan.mode === "initialize"
      ? "Mode: initialize an empty demo database (no rows will be deleted)."
      : "Mode: clear demo rows and restore the canonical demo data.",
  );

  return lines;
}
