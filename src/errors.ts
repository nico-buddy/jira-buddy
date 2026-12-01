export type ErrorCode =
  | "USAGE"
  | "CONFIG"
  | "PERMISSION"
  | "HTTP"
  | "NOT_FOUND"
  | "CONNECTION"
  | "TIMEOUT"
  | "UNKNOWN";

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export class PermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermissionError";
  }
}

export class JiraHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly method: string,
    public readonly requestPath: string,
    public readonly detail: string
  ) {
    super(
      `Jira request failed (${status}${statusText ? ` ${statusText}` : ""}) for ${method} ${requestPath}` +
        (detail ? `: ${detail}` : "")
    );
    this.name = "JiraHttpError";
  }
}

export class JiraConnectionError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = "JiraConnectionError";
  }
}

export class JiraTimeoutError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = "JiraTimeoutError";
  }
}

export function describeError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const value = err as { message?: unknown; code?: unknown };
    if (typeof value.message === "string" && value.message) return value.message;
    if (typeof value.code === "string" && value.code) return value.code;
  }
  return String(err);
}

export function errorCodeFor(err: unknown): ErrorCode {
  if (err instanceof UsageError) return "USAGE";
  if (err instanceof ConfigError) return "CONFIG";
  if (err instanceof PermissionError) return "PERMISSION";
  if (err instanceof JiraTimeoutError) return "TIMEOUT";
  if (err instanceof JiraConnectionError) return "CONNECTION";
  if (err instanceof JiraHttpError) return err.status === 404 ? "NOT_FOUND" : "HTTP";

  if (err && typeof err === "object") {
    const cause = (err as { cause?: { code?: unknown } }).cause;
    const code = typeof cause?.code === "string" ? cause.code : undefined;
    if (code && /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)/.test(code)) return "CONNECTION";
  }

  return "UNKNOWN";
}

export function exitCodeFor(err: unknown): number {
  if (err instanceof PermissionError) return 5;
  if (err instanceof UsageError || err instanceof ConfigError) return 2;
  if (err instanceof JiraTimeoutError) return 4;
  if (err instanceof JiraConnectionError) return 3;
  return 1;
}
