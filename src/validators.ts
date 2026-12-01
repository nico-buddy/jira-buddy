import { COMMANDS, LIST_COMMAND_NAMES, type CliValues } from "./router";
import { UsageError } from "./errors";

/**
 * Per-command option rules. Replaces the 60-line if-chain in the old
 * validateCommandOptions. Adding a command's option rules = one entry.
 */
interface OptionRule {
  /** Flags this command accepts (besides the global ones). */
  allowed: ReadonlySet<string>;
}

const S = (arr: string[]): ReadonlySet<string> => new Set(arr);

const OPTION_RULES: Record<string, OptionRule> = {
  search:       { allowed: S(["fields", "limit", "start", "file", "expand"]) },
  issue:        { allowed: S(["fields", "comments", "comments-limit"]) },
  comments:     { allowed: S(["limit", "start"]) },
  worklog:      { allowed: S(["limit", "start"]) },
  changelog:    { allowed: S(["limit", "start"]) },
  transitions:  { allowed: S([]) },
  attachments:  { allowed: S([]) },
  attachment:   { allowed: S(["out", "force"]) },
  filters:      { allowed: S([]) },
  projects:     { allowed: S([]) },
  users:        { allowed: S(["limit"]) },
  versions:     { allowed: S([]) },
  me:           { allowed: S([]) },
  doctor:       { allowed: S([]) },
  // 写操作
  create:       { allowed: S(["project", "issue-type", "summary", "description", "priority", "assignee", "labels", "yes"]) },
  transition:   { allowed: S(["to", "body", "yes"]) },
  comment:      { allowed: S(["body", "yes"]) },
  assign:       { allowed: S(["to", "yes"]) },
  "worklog-add":{ allowed: S(["time", "body", "started", "yes"]) },
  config:       { allowed: S(["config"]) }, // only --config is meaningful for `config path`
  completion:   { allowed: S([]) },
};

/** Global flags valid for every command (handled centrally, not per-command). */
const GLOBAL_FLAGS: ReadonlySet<string> = S([
  "config", "format", "audit-log", "json-compact", "verbose", "help", "version",
]);

/** Flags that are only meaningful for list commands. */
const LIST_ONLY_FORMATS: ReadonlySet<string> = new Set(["csv", "tsv"]);

/**
 * Validate that the options the user passed make sense for the given command.
 * Throws UsageError on any mismatch.
 */
export function validateCommandOptions(
  command: string,
  args: string[],
  values: CliValues
): void {
  const rule = OPTION_RULES[command];
  if (!rule) throw new UsageError(`Unknown command "${command}"`);

  // config has a historical special case: --audit-log is rejected even though
  // it is a global flag for other commands, because config never touches Jira.
  if (command === "config" && values["audit-log"] !== undefined) {
    throw new UsageError("--audit-log is not valid for config");
  }

  // 1. Reject command-specific flags that don't belong to this command.
  for (const key of Object.keys(values)) {
    if (GLOBAL_FLAGS.has(key)) continue;
    if (!rule.allowed.has(key)) {
      throw new UsageError(`--${key} is not valid for ${command}`);
    }
  }

  // 2. Positional argument count per command's arg shape.
  validateArgShape(command, args, values);
}

function validateArgShape(command: string, args: string[], values: CliValues): void {
  if (command === "search") {
    if (args.length > 1) {
      throw new UsageError(`Unexpected arguments: ${args.slice(1).join(" ")}`);
    }
    if (values.file !== undefined && args.length > 0) {
      throw new UsageError("Use either --file or a JQL argument, not both");
    }
    return;
  }

  // config and completion are special: handled separately in main.
  if (command === "config" || command === "completion") {
    if (command === "completion" && args.length !== 1) {
      throw new UsageError("Usage: jirab completion <bash|zsh|fish>");
    }
    return;
  }

  const def = COMMANDS[command];
  if (!def) throw new UsageError(`Unknown command "${command}"`);

  if (def.args === "none") {
    if (args.length > 0) {
      throw new UsageError(`Unexpected arguments: ${args.join(" ")}`);
    }
    return;
  }

  // args === "one": exactly one positional required.
  if (args.length !== 1) {
    const placeholder = command === "attachment" ? "attachment-id" : "issue-key";
    throw new UsageError(`Usage: jirab ${command} <${placeholder}>`);
  }
}

/** csv/tsv formats are only valid for list commands. */
export function assertListFormat(command: string, format: string): void {
  if (LIST_ONLY_FORMATS.has(format) && !isListCommand(command)) {
    throw new UsageError(
      `--format ${format} is only valid for list commands: ${LIST_COMMAND_NAMES.join(", ")}`
    );
  }
}

function isListCommand(command: string): boolean {
  return Boolean(COMMANDS[command]?.isList);
}
