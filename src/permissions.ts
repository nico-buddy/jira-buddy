import { ConfigError, PermissionError } from "./errors";

/** Every operation is either a read or a write. Writes are gated. */
export type Access = "read" | "write";

/** Profile-level policy. `readonly` is the safe default. */
export type AccessMode = "readonly" | "readwrite";

export interface OperationRef {
  id: string;
  access: Access;
}

export interface ResolvedPermissions {
  mode: AccessMode;
  allow: string[];
  deny: string[];
  /** False when no `permissions` block was configured (defaults apply). */
  configured: boolean;
}

export const DEFAULT_PERMISSIONS: ResolvedPermissions = {
  mode: "readonly",
  allow: [],
  deny: [],
  configured: false,
};

/**
 * Stable operation ids. Keep them stable — users put them in allow/deny lists.
 * Read operations are registered for documentation; only writes are gated.
 */
export const OPERATIONS: Record<string, OperationRef> = {
  search: { id: "search.run", access: "read" },
  issue: { id: "issue.read", access: "read" },
  comments: { id: "issue.comments.read", access: "read" },
  worklog: { id: "worklog.read", access: "read" },
  transitions: { id: "issue.transitions.read", access: "read" },
  attachments: { id: "attachment.list", access: "read" },
  attachment: { id: "attachment.download", access: "read" },
  changelog: { id: "issue.changelog.read", access: "read" },
  filters: { id: "filter.list", access: "read" },
  projects: { id: "project.list", access: "read" },
  users: { id: "user.search", access: "read" },
  versions: { id: "version.list", access: "read" },
  me: { id: "me.read", access: "read" },
  doctor: { id: "doctor.run", access: "read" },

  create: { id: "issue.create", access: "write" },
  transition: { id: "issue.transition", access: "write" },
  comment: { id: "issue.comment", access: "write" },
  assign: { id: "issue.assign", access: "write" },
  "worklog-add": { id: "worklog.add", access: "write" },
};

const ACCESS_MODES: readonly AccessMode[] = ["readonly", "readwrite"];
const PATTERN_RE = /^[A-Za-z0-9_*.:-]+$/;

function parsePatternList(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ConfigError(`${field} must be an array of strings`);
  }
  return value.map((item, index) => {
    if (typeof item !== "string" || item.trim() === "") {
      throw new ConfigError(`${field}[${index}] must be a non-empty string`);
    }
    const pattern = item.trim().toLowerCase();
    if (!PATTERN_RE.test(pattern)) {
      throw new ConfigError(`${field}[${index}] is not a valid pattern: ${pattern}`);
    }
    return pattern;
  });
}

export function parsePermissions(value: unknown, field = "permissions"): ResolvedPermissions {
  if (value === undefined) return { ...DEFAULT_PERMISSIONS, allow: [], deny: [] };
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ConfigError(`${field} must be an object`);
  }

  const raw = value as { mode?: unknown; allow?: unknown; deny?: unknown };
  let mode: AccessMode = "readonly";
  if (raw.mode !== undefined) {
    if (typeof raw.mode !== "string" || !ACCESS_MODES.includes(raw.mode as AccessMode)) {
      throw new ConfigError(`${field}.mode must be readonly or readwrite`);
    }
    mode = raw.mode as AccessMode;
  }

  return {
    mode,
    allow: parsePatternList(raw.allow, `${field}.allow`),
    deny: parsePatternList(raw.deny, `${field}.deny`),
    configured: true,
  };
}

function matchesPattern(pattern: string, id: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(id.toLowerCase());
}

export function matchesAnyPattern(patterns: readonly string[], id: string): boolean {
  return patterns.some((pattern) => matchesPattern(pattern, id));
}

/**
 * Gate a command by its operation id. Read operations always pass.
 * Writes require mode=readwrite, must not be denied, and — if allow is
 * non-empty — must be explicitly allowed.
 */
export function assertPermission(permissions: ResolvedPermissions, command: string): void {
  const op = OPERATIONS[command];
  if (!op || op.access === "read") return;

  if (permissions.mode !== "readwrite") {
    throw new PermissionError(
      `Command "${command}" (${op.id}) is a write operation, but permissions.mode is "${permissions.mode}". ` +
        `Set "permissions": { "mode": "readwrite" } in your config to enable writes.`
    );
  }
  if (matchesAnyPattern(permissions.deny, op.id)) {
    throw new PermissionError(
      `Command "${command}" (${op.id}) is denied by permissions.deny.`
    );
  }
  if (permissions.allow.length > 0 && !matchesAnyPattern(permissions.allow, op.id)) {
    throw new PermissionError(
      `Command "${command}" (${op.id}) is not in permissions.allow.`
    );
  }
}
