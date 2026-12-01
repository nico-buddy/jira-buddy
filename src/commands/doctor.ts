import { describeError } from "../errors";
import type { CommandContext, CommandResult } from "./types";

type CheckStatus = "ok" | "warn" | "fail";

interface CheckRow {
  check: string;
  status: CheckStatus;
  detail: string;
}

export async function runDoctorCommand(ctx: CommandContext): Promise<CommandResult> {
  const checks: CheckRow[] = [];
  let exitCode = 0;

  checks.push({
    check: "config",
    status: "ok",
    detail: ctx.config.configPath ?? "environment only",
  });
  checks.push({ check: "base URL", status: "ok", detail: ctx.config.baseUrl });
  checks.push({
    check: "auth",
    status: "ok",
    detail:
      ctx.config.auth.kind === "token"
        ? `token (${ctx.config.authSource})`
        : `basic (${ctx.config.auth.username}, ${ctx.config.authSource})`,
  });

  try {
    const info = await ctx.jira.serverInfo();
    const version = info.version ?? info.versionNumbers?.join(".") ?? "unknown";
    checks.push({
      check: "server",
      status: "ok",
      detail: `Jira ${version}${info.deploymentType ? ` (${info.deploymentType})` : ""}`,
    });
  } catch (err) {
    checks.push({ check: "server", status: "fail", detail: describeError(err) });
    return toResult(checks, 1, ctx);
  }

  try {
    const user = await ctx.jira.myself();
    checks.push({
      check: "identity",
      status: "ok",
      detail: `${user.displayName ?? user.name ?? "unknown"} (${user.name ?? "-"})`,
    });
  } catch (err) {
    checks.push({ check: "identity", status: "fail", detail: describeError(err) });
    return toResult(checks, 1, ctx);
  }

  const perms = ctx.config.permissions;
  checks.push({
    check: "mode",
    status: "ok",
    detail: perms.configured
      ? `${perms.mode}${perms.allow.length ? `, allow: ${perms.allow.join(",")}` : ""}${perms.deny.length ? `, deny: ${perms.deny.join(",")}` : ""}`
      : "readonly (default; no permissions block configured)",
  });

  return toResult(checks, exitCode, ctx);
}

function toResult(checks: CheckRow[], exitCode: number, ctx: CommandContext): CommandResult {
  return {
    data: {
      baseUrl: ctx.config.baseUrl,
      configPath: ctx.config.configPath,
      auth: ctx.config.auth.kind,
      healthy: exitCode === 0,
      checks,
    },
    table: {
      columns: [{ name: "CHECK" }, { name: "STATUS" }, { name: "DETAIL" }],
      rows: checks.map((check) => ({
        CHECK: check.check,
        STATUS: check.status,
        DETAIL: check.detail,
      })),
    },
    exitCode,
  };
}
