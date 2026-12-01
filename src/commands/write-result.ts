import type { CommandResult } from "./types";

/**
 * Build the result envelope for a write command.
 * In dry-run mode nothing is sent; the exact request body is returned so the
 * caller can review it. `--yes` sets dryRun=false and really submits.
 */
export function writeResult(options: {
  command: string;
  target: string;
  operation: string;
  method: string;
  path: string;
  body: unknown;
  dryRun: boolean;
  result?: unknown;
  warnings?: string[];
}): CommandResult {
  const { command, target, operation, method, path, body, dryRun, result } = options;
  return {
    data: {
      command,
      target,
      operation,
      dryRun,
      request: { method, path, body },
      ...(result === undefined ? {} : { result }),
      ...(dryRun
        ? { message: "dry-run: nothing was sent. Re-run with --yes to submit." }
        : {}),
    },
    warnings: [
      ...(options.warnings ?? []),
      ...(dryRun ? [] : ["write operation submitted; do not retry blindly on error"]),
    ],
  };
}
