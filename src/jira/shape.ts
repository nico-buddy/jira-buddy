import type { JiraUser } from "./types";

/** Jira Cloud may return ADF documents; Jira Server returns wiki-markup strings. */
export function textOf(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map(textOf).filter((part) => part !== "").join("\n");
  }
  if (typeof value === "object") {
    const node = value as { type?: unknown; text?: unknown; content?: unknown };
    if (typeof node.text === "string") return node.text;
    if (Array.isArray(node.content)) {
      const block = node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock";
      return node.content
        .map(textOf)
        .filter((part) => part !== "")
        .join(block ? "\n" : "");
    }
  }
  return "";
}

export function userName(user: JiraUser | null | undefined, fallback = "Unassigned"): string {
  if (!user) return fallback;
  return user.displayName ?? user.name ?? user.key ?? fallback;
}

export function userAccount(user: JiraUser | null | undefined): string {
  if (!user) return "";
  return user.name ?? user.key ?? user.displayName ?? "";
}

export function formatBytes(bytes: number | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "-";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
}
