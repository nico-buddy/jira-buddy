import { writeAuditLog, type AuditEntry } from "./audit";
import { runCompletionCommand } from "./commands/completion";
import { runConfigCommand } from "./commands/config";
import type { CommandContext } from "./commands/types";
import {
  loadConfig,
  OUTPUT_FORMATS,
  type ConfigOverrides,
  type OutputFormat,
  type ResolvedConfig,
} from "./config/config";
import {
  ConfigError,
  UsageError,
  describeError,
  errorCodeFor,
  exitCodeFor,
} from "./errors";
import {
  loadDotEnv,
  nonNegativeInteger,
  parseFields,
  resolveTextInput,
} from "./input";
import { createJiraClient, type JiraClient } from "./jira/client";
import { resolveFormat, type ErrorEnvelope, type ResolvedFormat, type SuccessEnvelope } from "./output/envelope";
import { renderOutput } from "./output/format";
import {
  resolveCommand,
  type CliValues,
  type CommandExecOptions,
} from "./router";
import {
  assertListFormat,
  validateCommandOptions,
} from "./validators";
import { parseArgs } from "node:util";
import { VERSION } from "./version";

export interface CliDeps {
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  stdin?: NodeJS.ReadableStream;
  stdoutIsTTY?: boolean;
  stdinIsTTY?: boolean;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
  jiraFactory?: (config: ResolvedConfig) => JiraClient;
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const started = Date.now();
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const stdin = deps.stdin ?? process.stdin;
  const cwd = deps.cwd ?? process.cwd();
  const env = deps.env ?? process.env;
  const stdoutIsTTY = deps.stdoutIsTTY ?? Boolean(process.stdout.isTTY);
  const stdinIsTTY = deps.stdinIsTTY ?? Boolean(process.stdin.isTTY);

  let command = "jirab";
  let config: ResolvedConfig | undefined;
  let format: ResolvedFormat = stdoutIsTTY ? "table" : "json";
  let target: string | undefined;
  let values: CliValues = {};

  try {
    const parsed = parseCliArgs(argv);
    values = parsed.values;
    const positionals = parsed.positionals;

    if (values.format !== undefined && !isOutputFormat(values.format)) {
      throw new UsageError(`--format must be one of: ${OUTPUT_FORMATS.join(", ")}`);
    }
    format = resolveFormat(
      (values.format as OutputFormat | undefined) ?? envFormat(env) ?? "auto",
      stdoutIsTTY
    );

    if (values.version) {
      stdout.write(`jirab ${VERSION}\n`);
      return 0;
    }

    const requested = positionals[0];
    if (!requested || values.help || requested === "help") {
      stdout.write(`${HELP}\n`);
      return 0;
    }

    const resolved = resolveCommand(requested);
    command = resolved.name;
    const args = positionals.slice(1);

    validateCommandOptions(command, args, values);

    // config command is handled inline — no Jira client needed.
    if (command === "config") {
      assertListFormat(command, format);
      return runConfigSubcommand(args, values, deps, env, cwd, stdout, format, started);
    }

    if (command === "completion") {
      const result = runCompletionCommand(args[0]);
      const text = format === "json"
        ? JSON.stringify({ ok: true, command: "completion", data: result.data }, null, 2)
        : result.detail![0].value;
      stdout.write(`${text}\n`);
      return 0;
    }

    if (!deps.env) {
      loadDotEnv(cwd);
    }

    const overrides: ConfigOverrides = {
      configPath: values.config,
      format: values.format as OutputFormat | undefined,
      auditLog: values["audit-log"],
    };
    config = loadConfig(overrides, {
      env,
      cwd,
      homeDir: deps.homeDir,
      platform: deps.platform,
    });
    format = resolveFormat(config.output.format, stdoutIsTTY);

    assertListFormat(command, format);

    const fields = parseFields(values.fields);
    const startAt = nonNegativeInteger(values.start, "--start");
    const jql = command === "search"
      ? await resolveTextInput(args, values.file, stdin, stdinIsTTY, cwd, "JQL")
      : undefined;

    target = auditTarget(command, args, jql);

    const factory = deps.jiraFactory ?? createJiraClient;
    const jira = factory(config);
    const ctx: CommandContext = { config, jira };

    const opts: CommandExecOptions = { fields, startAt, jql, cwd };
    // config is handled above; all other commands have a def.
    if (!resolved.def) throw new UsageError(`Unknown command "${requested}"`);
    const result = await resolved.def.handler(ctx, args, values, opts);

    for (const warning of result.warnings ?? []) {
      stderr.write(`warning: ${warning}\n`);
    }

    const durationMs = Date.now() - started;
    const envelope: SuccessEnvelope = {
      ok: true,
      command,
      baseUrl: config.baseUrl,
      data: result.data,
      warnings: result.warnings && result.warnings.length > 0 ? result.warnings : undefined,
      durationMs,
    };

    const text = renderOutput({
      envelope,
      format,
      compact: Boolean(values["json-compact"]),
      table: result.table,
      detail: result.detail,
      maxColWidth: config.output.maxColWidth,
    });
    if (text.length > 0) stdout.write(`${text}\n`);

    await maybeAudit(
      config,
      {
        ts: new Date().toISOString(),
        baseUrl: config.baseUrl,
        command,
        target,
        ok: true,
        count: result.table?.rows.length,
        durationMs,
      },
      stderr
    );

    return result.exitCode ?? 0;
  } catch (err) {
    const durationMs = Date.now() - started;
    const code = errorCodeFor(err);
    const reason = describeError(err);

    if (config) {
      await maybeAudit(
        config,
        {
          ts: new Date().toISOString(),
          baseUrl: config.baseUrl,
          command,
          target,
          ok: false,
          code,
          reason: reason.slice(0, 500),
          durationMs,
        },
        stderr
      );
    }

    if (format === "json") {
      const envelope: ErrorEnvelope = { ok: false, command, code, reason, durationMs };
      stdout.write(`${JSON.stringify(envelope)}\n`);
    } else {
      stderr.write(`jirab: ${reason}\n`);
      if (err instanceof UsageError) {
        stderr.write("Run 'jirab --help' for usage.\n");
      }
    }

    if (values.verbose && err instanceof Error && err.stack) {
      stderr.write(`${err.stack}\n`);
    }

    return exitCodeFor(err);
  }
}

function parseCliArgs(argv: string[]): { values: CliValues; positionals: string[] } {
  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        config: { type: "string", short: "c" },
        fields: { type: "string" },
        format: { type: "string" },
        limit: { type: "string", short: "l" },
        start: { type: "string" },
        comments: { type: "boolean" },
        "comments-limit": { type: "string" },
        file: { type: "string", short: "f" },
        out: { type: "string", short: "o" },
        force: { type: "boolean" },
        expand: { type: "string" },
        "audit-log": { type: "string" },
        "json-compact": { type: "boolean" },
        verbose: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "V" },
        // 只读增强
        query: { type: "string" },
        // 写操作
        yes: { type: "boolean" },
        project: { type: "string" },
        "issue-type": { type: "string" },
        summary: { type: "string" },
        description: { type: "string" },
        priority: { type: "string" },
        assignee: { type: "string" },
        labels: { type: "string" },
        to: { type: "string" },
        body: { type: "string" },
        time: { type: "string" },
        started: { type: "string" },
      },
    });
    return { values: parsed.values as CliValues, positionals: parsed.positionals };
  } catch (err) {
    throw new UsageError(err instanceof Error ? err.message : String(err));
  }
}

async function runConfigSubcommand(
  args: string[],
  values: CliValues,
  deps: CliDeps,
  env: NodeJS.ProcessEnv,
  cwd: string,
  stdout: NodeJS.WritableStream,
  format: ResolvedFormat,
  started: number
): Promise<number> {
  const result = runConfigCommand({
    args,
    configPath: values.config,
    env,
    cwd,
    homeDir: deps.homeDir,
    platform: deps.platform,
  });
  const durationMs = Date.now() - started;

  if (format === "json") {
    stdout.write(`${JSON.stringify({ ...result.data, durationMs }, null, 2)}\n`);
  } else {
    stdout.write(`${result.message}\n`);
  }
  return 0;
}

function auditTarget(command: string, args: string[], jql: string | undefined): string | undefined {
  if (command === "search") return jql;
  if (args.length > 0) return args[0];
  return undefined;
}

function envFormat(env: NodeJS.ProcessEnv): OutputFormat | undefined {
  const value = env.JIRAB_FORMAT;
  return value && isOutputFormat(value) ? value : undefined;
}

function isOutputFormat(value: string): value is OutputFormat {
  return (OUTPUT_FORMATS as readonly string[]).includes(value);
}

async function maybeAudit(
  config: ResolvedConfig,
  entry: AuditEntry,
  stderr: NodeJS.WritableStream
): Promise<void> {
  if (!config.audit.enabled || !config.audit.path) return;
  const warning = await writeAuditLog(config.audit.path, entry, {
    maxBytes: config.audit.maxBytes,
  });
  if (warning) stderr.write(`warning: ${warning}\n`);
}

const HELP = `jirab — Jira CLI for humans and AI agents (reads always on; writes gated)

Usage:
  jirab <command> [arguments] [options]

Read commands:
  search <jql|->        Run a JQL search (pass JQL, - for stdin, or --file)
  issue <KEY>           Show one issue (alias: get)
  comments <KEY>        List comments on an issue
  worklog <KEY>         List worklogs (time tracking) on an issue
  changelog <KEY>       List issue change history
  transitions <KEY>     List available workflow transitions
  attachments <KEY>     List attachments on an issue
  attachment <ID>       Download one attachment by id
  filters               List favourite saved JQL filters
  projects              List visible projects
  users <query>         Search users by username/name
  versions <PROJECT>    List project versions
  me                    Show the Jira account in use
  doctor                Check config, connectivity, auth and permissions

Write commands (need permissions.mode=readwrite; --yes to submit):
  create                Create an issue (--project --summary [--issue-type ...])
  transition <KEY>      Apply a workflow transition (--to <id>)
  comment <KEY>         Add a comment (--body <text>)
  assign <KEY>          Assign or unassign (--to <user|none>)
  worklog-add <KEY>     Log work (--time <2h> [--comment ...])

Utility:
  config path           Print the config file in use
  completion <shell>    Print shell completion script (bash|zsh|fish)

Options:
  -c, --config <path>       Config file
      --fields <a,b>        Fields to request (search, issue)
  -l, --limit <n>           Max results (search, comments, worklog)
      --start <n>           Pagination offset (search, comments, worklog)
      --comments            Include comments in issue output
      --comments-limit <n>  Max comments included by issue
  -f, --file <path>         Read JQL from a file (search)
  -o, --out <path>          File to write, or a directory ending in / (attachment)
      --force               Overwrite an existing file (attachment)
      --expand <fields>     Expand Jira fields (search, e.g. changelog)
      --format <fmt>        auto|table|json|csv|tsv (default: auto)
      --json-compact        Compact JSON (one line, no indent)
      --audit-log <path>    Append a JSONL audit record
  -v, --verbose             Print stack traces
  -h, --help                Show this help
  -V, --version             Show version

Write flags:
      --yes                 Actually submit (writes are dry-run by default)
      --project <KEY>       Project key (create)
      --issue-type <name>   Issue type name (create, default: Task)
      --summary <text>      Issue summary (create)
      --description <text>  Issue description (create)
      --priority <name>     Priority name (create)
      --assignee <user>     Assignee (create)
      --labels <a,b>        Labels (create)
      --to <id|user>        Transition id (transition) or user (assign)
      --body <text>         Comment body (comment/transition/worklog-add)
      --time <2h>           Time spent (worklog-add)
      --started <iso>       Worklog start time (worklog-add)

Exit codes:
  0 ok | 1 Jira request | 2 usage/config | 3 connection | 4 timeout | 5 permission | 130 interrupted

Config discovery:
  --config > $JIRAB_CONFIG > ./jirab.config.json > user config
  User config: %APPDATA%\\jirab\\config.json (Windows) or ~/.config/jirab/config.json

Environment:
  JIRAB_BASE_URL, JIRAB_TOKEN, or JIRAB_USERNAME + JIRAB_PASSWORD
  Legacy: JIRA_BASE_URL, JIRA_TOKEN, JIRA_USERNAME, JIRA_PASSWORD
  Fallbacks: ~/.zcode/cli/config.json -> mcp.servers.jira.env
             %APPDATA%\\dock\\config.json -> MCP app named "Jira"
  .env in the current directory is loaded automatically

Examples:
  jirab me
  jirab search "assignee = currentUser() AND statusCategory != done ORDER BY updated DESC" --limit 10
  echo "project = DEMO AND status = Open" | jirab search -
  jirab issue DEMO-28645
  jirab issue DEMO-28645 --comments --comments-limit 20
  jirab comments DEMO-28645 --limit 20 --format csv
  jirab worklog DEMO-28645 --limit 20 --format json --json-compact
  jirab transitions DEMO-28645
  jirab changelog DEMO-28645
  jirab projects
  jirab users alice
  jirab versions DEMO
  jirab attachment 42301 --out ./downloads/
  jirab doctor --format json

  # writes need permissions.mode=readwrite in config; dry-run by default
  jirab create --project DEMO --summary "New bug" --issue-type Bug
  jirab transition DEMO-1 --to 31 --yes
  jirab comment DEMO-1 --body "Fixed in v2" --yes
  jirab assign DEMO-1 --to alice --yes
  jirab worklog-add DEMO-1 --time 2h --yes`;
