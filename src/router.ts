import { runAttachmentCommand } from "./commands/attachment";
import { runAttachmentsCommand } from "./commands/attachments";
import { runCommentsCommand } from "./commands/comments";
import { runDoctorCommand } from "./commands/doctor";
import { runIssueCommand } from "./commands/issue";
import { runMeCommand } from "./commands/me";
import { runSearchCommand } from "./commands/search";
import { runTransitionsCommand } from "./commands/transitions";
import type { CommandContext, CommandResult } from "./commands/types";
import { runWorklogCommand } from "./commands/worklog";
import { UsageError } from "./errors";

/** Parsed CLI option values, shared across the router and main. */
export interface CliValues {
  config?: string;
  fields?: string;
  format?: string;
  limit?: string;
  start?: string;
  comments?: boolean;
  "comments-limit"?: string;
  file?: string;
  out?: string;
  force?: boolean;
  expand?: string;
  "audit-log"?: string;
  "json-compact"?: boolean;
  verbose?: boolean;
  help?: boolean;
  version?: boolean;
}

/** How positional arguments are accepted by a command. */
export type ArgShape = "none" | "one" | "jql";

export interface CommandDef {
  /** Canonical handler. Always receives all four args; adapters ignore what they don't need. */
  handler: CommandHandler;
  /** True for list-style commands (valid for csv/tsv output). */
  isList: boolean;
  /** Positional argument shape. */
  args: ArgShape;
}

export type CommandHandler = (
  ctx: CommandContext,
  args: string[],
  values: CliValues,
  opts: CommandExecOptions
) => Promise<CommandResult>;

export interface CommandExecOptions {
  fields: string[] | undefined;
  startAt: number | undefined;
  jql: string | undefined;
  cwd: string;
}

/** Alias map: user-facing name -> canonical name. */
export const COMMAND_ALIASES: Record<string, string> = { get: "issue" };

/**
 * Declarative command registry. Adding a command = adding one entry here
 * plus one entry in validators.OPTION_RULES. No switch, no Set to update.
 */
export const COMMANDS: Record<string, CommandDef> = {
  search:       { handler: searchAdapter,       isList: true,  args: "jql" },
  issue:        { handler: issueAdapter,        isList: false, args: "one" },
  comments:     { handler: commentsAdapter,     isList: true,  args: "one" },
  worklog:      { handler: worklogAdapter,      isList: true,  args: "one" },
  transitions:  { handler: transitionsAdapter,  isList: true,  args: "one" },
  attachments:  { handler: attachmentsAdapter,  isList: true,  args: "one" },
  attachment:   { handler: attachmentAdapter,   isList: false, args: "one" },
  me:           { handler: meAdapter,           isList: true,  args: "none" },
  doctor:       { handler: doctorAdapter,       isList: true,  args: "none" },
};

// --- adapters: translate CliValues -> each command's own option shape ---
// Declared as function statements so they are hoisted and can be referenced
// by the COMMANDS table above their textual definition.

function searchAdapter(ctx: CommandContext, _args: string[], values: CliValues, opts: CommandExecOptions): Promise<CommandResult> {
  const limit = limitOf(values.limit, ctx.config.guard.defaultLimit, ctx.config.guard.maxLimit, "--limit");
  return runSearchCommand(ctx, {
    jql: opts.jql!,
    fields: opts.fields,
    limit,
    startAt: opts.startAt ?? 0,
    expand: values.expand,
  });
}

function issueAdapter(ctx: CommandContext, args: string[], values: CliValues, opts: CommandExecOptions): Promise<CommandResult> {
  const commentLimit = limitOf(
    values["comments-limit"],
    ctx.config.guard.defaultCommentLimit,
    ctx.config.guard.maxCommentLimit,
    "--comments-limit"
  );
  return runIssueCommand(ctx, {
    issueKey: args[0],
    fields: opts.fields,
    includeComments: Boolean(values.comments),
    commentLimit,
  });
}

function commentsAdapter(ctx: CommandContext, args: string[], values: CliValues, opts: CommandExecOptions): Promise<CommandResult> {
  const limit = limitOf(values.limit, ctx.config.guard.defaultCommentLimit, ctx.config.guard.maxCommentLimit, "--limit");
  return runCommentsCommand(ctx, { issueKey: args[0], limit, startAt: opts.startAt ?? 0 });
}

function worklogAdapter(ctx: CommandContext, args: string[], values: CliValues, opts: CommandExecOptions): Promise<CommandResult> {
  const limit = limitOf(values.limit, ctx.config.guard.defaultWorklogLimit, ctx.config.guard.maxWorklogLimit, "--limit");
  return runWorklogCommand(ctx, { issueKey: args[0], limit, startAt: opts.startAt ?? 0 });
}

function transitionsAdapter(ctx: CommandContext, args: string[]): Promise<CommandResult> {
  return runTransitionsCommand(ctx, { issueKey: args[0] });
}

function attachmentsAdapter(ctx: CommandContext, args: string[]): Promise<CommandResult> {
  return runAttachmentsCommand(ctx, { issueKey: args[0] });
}

function attachmentAdapter(ctx: CommandContext, args: string[], values: CliValues, opts: CommandExecOptions): Promise<CommandResult> {
  return runAttachmentCommand(ctx, {
    attachmentId: args[0],
    out: values.out,
    force: Boolean(values.force),
    cwd: opts.cwd,
  });
}

function meAdapter(ctx: CommandContext): Promise<CommandResult> {
  return runMeCommand(ctx);
}

function doctorAdapter(ctx: CommandContext): Promise<CommandResult> {
  return runDoctorCommand(ctx);
}

// --- helpers ---

function limitOf(raw: string | undefined, fallback: number, max: number, flag: string): number {
  const n = positiveInteger(raw, flag) ?? fallback;
  if (n > max) throw new UsageError(`${flag} must be <= ${max}`);
  return n;
}

function positiveInteger(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) <= 0) {
    throw new UsageError(`${flag} must be a positive integer`);
  }
  return Number(value);
}

/** Commands that are handled inline in main (no Jira client needed). */
const INLINE_COMMANDS = new Set(["config", "completion"]);

/** Resolve a user-typed command (including alias) to its canonical def, or throw. */
export function resolveCommand(requested: string): { name: string; def: CommandDef | null } {
  const canonical = COMMAND_ALIASES[requested] ?? requested;
  if (INLINE_COMMANDS.has(canonical)) {
    return { name: canonical, def: null };
  }
  const def = COMMANDS[canonical];
  if (!def) {
    throw new UsageError(`Unknown command "${requested}"`);
  }
  return { name: canonical, def };
}

/** All canonical command names (for help text / iteration). */
export const COMMAND_NAMES = Object.keys(COMMANDS);

/** List-style command names (for csv/tsv validation). */
export const LIST_COMMAND_NAMES = COMMAND_NAMES.filter((name) => COMMANDS[name].isList);
