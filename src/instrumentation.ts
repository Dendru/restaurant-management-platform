import { assertServerEnv } from "@/lib/env";

/**
 * Runs once when a Next.js server instance starts. Failing here is intentional:
 * the app must not accept traffic with an unusable database URL or signing
 * secret. The error only contains variable names, never their values.
 */
export async function register() {
  // The Pages Router runs instrumentation in the Node.js runtime; the guard
  // exists only so an Edge runtime never tries to read server-only settings.
  if (process.env.NEXT_RUNTIME !== "edge") {
    assertServerEnv();
  }
}
