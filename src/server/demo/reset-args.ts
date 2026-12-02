/**
 * Decides whether the demo reset was asked to run as a dry run.
 *
 * `npm run demo:reset -- --dry-run` is not reliable: npm 10 consumes its own
 * `--dry-run` flag even after `--` and exports it to the script as
 * `npm_config_dry_run`. Both forms must therefore be treated as a dry run so a
 * requested plan can never turn into a destructive reset.
 */
const TRUTHY_NPM_FLAGS = new Set(["1", "true"]);

export function isDemoResetDryRun(
  args: readonly string[],
  npmDryRun: string | undefined = process.env.npm_config_dry_run,
): boolean {
  if (args.includes("--dry-run")) {
    return true;
  }

  return npmDryRun
    ? TRUTHY_NPM_FLAGS.has(npmDryRun.trim().toLowerCase())
    : false;
}
