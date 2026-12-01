import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConfigError } from "../errors";
import { parsePermissions, type ResolvedPermissions } from "../permissions";

export type OutputFormat = "auto" | "table" | "json" | "csv" | "tsv";

export const OUTPUT_FORMATS: readonly OutputFormat[] = ["auto", "table", "json", "csv", "tsv"];

export interface GuardSettings {
  defaultLimit: number;
  maxLimit: number;
  defaultCommentLimit: number;
  maxCommentLimit: number;
  defaultWorklogLimit: number;
  maxWorklogLimit: number;
  maxAttachmentBytes: number;
  requestTimeoutMs: number;
}

export interface OutputSettings {
  format: OutputFormat;
  maxColWidth: number;
}

export interface AuditSettings {
  enabled: boolean;
  path: string | null;
  /** Max bytes before the audit log is rotated (0 = no rotation). */
  maxBytes: number;
}

export type JiraAuth =
  | { kind: "token"; token: string }
  | { kind: "basic"; username: string; password: string };

export interface ResolvedConfig {
  baseUrl: string;
  auth: JiraAuth;
  /** Where the credentials came from: env, jirab.config.json, ~/.zcode or dock. */
  authSource: string;
  defaultFields: string[];
  guard: GuardSettings;
  output: OutputSettings;
  audit: AuditSettings;
  permissions: ResolvedPermissions;
  configPath: string | null;
}

export interface ConfigOverrides {
  configPath?: string;
  format?: OutputFormat;
  auditLog?: string;
}

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

export interface ConfigPathOptions extends LoadConfigOptions {
  configPath?: string;
}

interface ConfigFile {
  baseUrl?: unknown;
  token?: unknown;
  tokenEnv?: unknown;
  username?: unknown;
  usernameEnv?: unknown;
  password?: unknown;
  passwordEnv?: unknown;
  defaultFields?: unknown;
  guard?: unknown;
  output?: unknown;
  audit?: unknown;
  permissions?: unknown;
}

const DEFAULT_FIELDS = ["summary", "status", "issuetype", "priority", "assignee", "updated"];

const DEFAULT_GUARD: GuardSettings = {
  defaultLimit: 20,
  maxLimit: 100,
  defaultCommentLimit: 50,
  maxCommentLimit: 100,
  defaultWorklogLimit: 50,
  maxWorklogLimit: 100,
  maxAttachmentBytes: 50 * 1024 * 1024,
  requestTimeoutMs: 30000,
};

export function loadConfig(
  overrides: ConfigOverrides = {},
  options: LoadConfigOptions = {}
): ResolvedConfig {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;

  const configPath = resolveConfigPath({ configPath: overrides.configPath, env, cwd, homeDir, platform });
  const file = configPath ? readConfigFile(configPath) : {};
  const zcode = readZcodeEnv(homeDir);
  const dock = readDockEnv(env, homeDir, platform);

  const baseUrlPick = pick([
    ["env", envString(env, "JIRAB_BASE_URL") ?? envString(env, "JIRA_BASE_URL")],
    ["jirab.config.json", asString(file.baseUrl, "baseUrl")],
    ["~/.zcode", zcode.JIRA_BASE_URL],
    ["dock", dock.JIRA_BASE_URL],
  ]);
  const baseUrl = normalizeBaseUrl(baseUrlPick.value);

  const tokenPick = pick([
    ["env", envString(env, "JIRAB_TOKEN") ?? envString(env, "JIRA_TOKEN")],
    [
      "jirab.config.json",
      asString(file.token, "token") ?? lookupEnv(env, file.tokenEnv, "tokenEnv"),
    ],
    ["~/.zcode", zcode.JIRA_TOKEN],
    ["dock", dock.JIRA_TOKEN],
  ]);
  const usernamePick = pick([
    ["env", envString(env, "JIRAB_USERNAME") ?? envString(env, "JIRA_USERNAME")],
    [
      "jirab.config.json",
      asString(file.username, "username") ?? lookupEnv(env, file.usernameEnv, "usernameEnv"),
    ],
    ["~/.zcode", zcode.JIRA_USERNAME],
    ["dock", dock.JIRA_USERNAME],
  ]);
  const passwordPick = pick([
    ["env", envString(env, "JIRAB_PASSWORD") ?? envString(env, "JIRA_PASSWORD")],
    [
      "jirab.config.json",
      asString(file.password, "password") ?? lookupEnv(env, file.passwordEnv, "passwordEnv"),
    ],
    ["~/.zcode", zcode.JIRA_PASSWORD],
    ["dock", dock.JIRA_PASSWORD],
  ]);

  const auth = resolveAuth(tokenPick.value, usernamePick.value, passwordPick.value, env, file);
  const authSource =
    tokenPick.source ??
    (usernamePick.source === passwordPick.source ? usernamePick.source : "mixed") ??
    "unknown";

  return {
    baseUrl,
    auth,
    authSource,
    defaultFields: resolveDefaultFields(file.defaultFields),
    guard: resolveGuardSettings(file.guard, env, zcode, dock),
    output: resolveOutputSettings(file.output, env, overrides),
    audit: resolveAuditSettings(file.audit, env, overrides),
    permissions: parsePermissions(file.permissions),
    configPath,
  };
}

/** Locate the config file without requiring credentials. */
export function resolveConfigPath(options: ConfigPathOptions = {}): string | null {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;

  if (options.configPath) {
    const resolved = path.resolve(cwd, options.configPath);
    if (!fs.existsSync(resolved)) {
      throw new ConfigError(`Config file not found: ${resolved}`);
    }
    return resolved;
  }

  if (env.JIRAB_CONFIG) {
    const resolved = path.resolve(cwd, env.JIRAB_CONFIG);
    if (!fs.existsSync(resolved)) {
      throw new ConfigError(`Config file from JIRAB_CONFIG not found: ${resolved}`);
    }
    return resolved;
  }

  const local = path.join(cwd, "jirab.config.json");
  if (fs.existsSync(local)) return local;

  const userConfig =
    platform === "win32"
      ? path.join(env.APPDATA ?? path.join(homeDir, "AppData", "Roaming"), "jirab", "config.json")
      : path.join(env.XDG_CONFIG_HOME ?? path.join(homeDir, ".config"), "jirab", "config.json");

  return fs.existsSync(userConfig) ? userConfig : null;
}

function readConfigFile(filePath: string): ConfigFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ConfigError(`Failed to parse config file ${filePath}: ${message}`);
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ConfigError(`Config file ${filePath} must contain a single JSON object`);
  }

  const file = parsed as ConfigFile & { profiles?: unknown };
  if (file.profiles !== undefined) {
    throw new ConfigError(
      `${filePath} defines "profiles", which jirab does not support. ` +
        `Move the fields you need (baseUrl, tokenEnv, guard, ...) to the top level and remove "profiles".`
    );
  }

  return file;
}

/** ~/.zcode/cli/config.json 里的 mcp.servers.jira.env，作为凭据兜底。 */
function readZcodeEnv(homeDir: string): Record<string, string> {
  const cfgPath = path.join(homeDir, ".zcode", "cli", "config.json");
  if (!fs.existsSync(cfgPath)) return {};

  let cfg: unknown;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  } catch {
    return {};
  }

  const env = (cfg as { mcp?: { servers?: { jira?: { env?: unknown } } } })?.mcp?.servers?.jira?.env;
  if (env === null || typeof env !== "object" || Array.isArray(env)) return {};

  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(env as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "number") {
      result[key] = stripQuotes(String(value));
    }
  }
  return result;
}

/** %APPDATA%\dock\config.json 里名为 Jira 的 MCP 应用 env，作为最后兜底。 */
function readDockEnv(
  env: NodeJS.ProcessEnv,
  homeDir: string,
  platform: NodeJS.Platform
): Record<string, string> {
  const roaming =
    env.APPDATA ?? (platform === "win32" ? path.join(homeDir, "AppData", "Roaming") : null);
  if (!roaming) return {};

  const cfgPath = path.join(roaming, "dock", "config.json");
  if (!fs.existsSync(cfgPath)) return {};

  let cfg: unknown;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  } catch {
    return {};
  }

  const apps = (cfg as { apps?: unknown })?.apps;
  if (!Array.isArray(apps)) return {};

  const candidates = apps.filter((app): app is { name?: unknown; env: Record<string, unknown> } => {
    if (app === null || typeof app !== "object" || Array.isArray(app)) return false;
    const envValue = (app as { env?: unknown }).env;
    if (envValue === null || typeof envValue !== "object" || Array.isArray(envValue)) return false;
    return typeof (envValue as Record<string, unknown>).JIRA_BASE_URL === "string";
  });

  const chosen =
    candidates.find(
      (app) => typeof app.name === "string" && app.name.trim().toLowerCase() === "jira"
    ) ?? (candidates.length === 1 ? candidates[0] : undefined);
  if (!chosen) return {};

  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(chosen.env)) {
    if (!key.startsWith("JIRA_")) continue;
    if (typeof value === "string" || typeof value === "number") {
      result[key] = stripQuotes(String(value));
    }
  }
  return result;
}

function resolveAuth(
  token: string | undefined,
  username: string | undefined,
  password: string | undefined,
  env: NodeJS.ProcessEnv,
  file: ConfigFile
): JiraAuth {
  if (token) return { kind: "token", token };

  if (username && password) return { kind: "basic", username, password };

  if (!password && file.passwordEnv !== undefined) {
    const name = asString(file.passwordEnv, "passwordEnv");
    if (name && env[name] === undefined) {
      throw new ConfigError(`Environment variable ${name} referenced by passwordEnv is not set`);
    }
  }

  if (username && !password) {
    throw new ConfigError(
      "Missing Jira password. Set JIRAB_TOKEN, or JIRAB_USERNAME plus JIRAB_PASSWORD."
    );
  }

  throw new ConfigError(
    "Missing Jira credentials. Set JIRAB_TOKEN, or JIRAB_USERNAME plus JIRAB_PASSWORD. " +
      "They can also come from the config file or ~/.zcode/cli/config.json (mcp.servers.jira.env)."
  );
}

function normalizeBaseUrl(value: string | undefined): string {
  if (!value) {
    throw new ConfigError(
      "Missing Jira base URL. Set JIRAB_BASE_URL, add baseUrl to the config file, " +
        "or provide JIRA_BASE_URL via ~/.zcode/cli/config.json (mcp.servers.jira.env)."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError(`baseUrl must be an absolute URL (got "${value}")`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError(`baseUrl must use http or https (got "${value}")`);
  }

  return value.replace(/\/+$/, "");
}

function resolveDefaultFields(value: unknown): string[] {
  if (value === undefined) return [...DEFAULT_FIELDS];
  if (!Array.isArray(value) || value.length === 0) {
    throw new ConfigError("defaultFields must be a non-empty array of strings");
  }
  return value.map((field, index) => {
    if (typeof field !== "string" || field.trim() === "") {
      throw new ConfigError(`defaultFields[${index}] must be a non-empty string`);
    }
    return field.trim();
  });
}

function resolveGuardSettings(
  value: unknown,
  env: NodeJS.ProcessEnv,
  zcode: Record<string, string>,
  dock: Record<string, string>
): GuardSettings {
  const guard = asObject(value, "guard") ?? {};

  const settings: GuardSettings = {
    defaultLimit: toInteger(
      env.JIRAB_DEFAULT_LIMIT ?? guard.defaultLimit ?? DEFAULT_GUARD.defaultLimit,
      "guard.defaultLimit"
    ),
    maxLimit: toInteger(env.JIRAB_MAX_LIMIT ?? guard.maxLimit ?? DEFAULT_GUARD.maxLimit, "guard.maxLimit"),
    defaultCommentLimit: toInteger(
      env.JIRAB_DEFAULT_COMMENT_LIMIT ?? guard.defaultCommentLimit ?? DEFAULT_GUARD.defaultCommentLimit,
      "guard.defaultCommentLimit"
    ),
    maxCommentLimit: toInteger(
      env.JIRAB_MAX_COMMENT_LIMIT ?? guard.maxCommentLimit ?? DEFAULT_GUARD.maxCommentLimit,
      "guard.maxCommentLimit"
    ),
    defaultWorklogLimit: toInteger(
      env.JIRAB_DEFAULT_WORKLOG_LIMIT ??
        guard.defaultWorklogLimit ??
        DEFAULT_GUARD.defaultWorklogLimit,
      "guard.defaultWorklogLimit"
    ),
    maxWorklogLimit: toInteger(
      env.JIRAB_MAX_WORKLOG_LIMIT ?? guard.maxWorklogLimit ?? DEFAULT_GUARD.maxWorklogLimit,
      "guard.maxWorklogLimit"
    ),
    maxAttachmentBytes: toInteger(
      env.JIRAB_MAX_ATTACHMENT_BYTES ??
        guard.maxAttachmentBytes ??
        zcode.JIRA_MAX_ATTACHMENT_BYTES ??
        dock.JIRA_MAX_ATTACHMENT_BYTES ??
        DEFAULT_GUARD.maxAttachmentBytes,
      "guard.maxAttachmentBytes"
    ),
    requestTimeoutMs: toInteger(
      env.JIRAB_REQUEST_TIMEOUT_MS ??
        guard.requestTimeoutMs ??
        zcode.JIRA_REQUEST_TIMEOUT_MS ??
        dock.JIRA_REQUEST_TIMEOUT_MS ??
        DEFAULT_GUARD.requestTimeoutMs,
      "guard.requestTimeoutMs"
    ),
  };

  if (settings.defaultLimit < 1) throw new ConfigError("guard.defaultLimit must be >= 1");
  if (settings.maxLimit < settings.defaultLimit) {
    throw new ConfigError("guard.maxLimit must be >= guard.defaultLimit");
  }
  if (settings.defaultCommentLimit < 1) {
    throw new ConfigError("guard.defaultCommentLimit must be >= 1");
  }
  if (settings.maxCommentLimit < settings.defaultCommentLimit) {
    throw new ConfigError("guard.maxCommentLimit must be >= guard.defaultCommentLimit");
  }
  if (settings.defaultWorklogLimit < 1) {
    throw new ConfigError("guard.defaultWorklogLimit must be >= 1");
  }
  if (settings.maxWorklogLimit < settings.defaultWorklogLimit) {
    throw new ConfigError("guard.maxWorklogLimit must be >= guard.defaultWorklogLimit");
  }
  if (settings.maxAttachmentBytes < 1) {
    throw new ConfigError("guard.maxAttachmentBytes must be >= 1");
  }
  if (settings.requestTimeoutMs < 1) {
    throw new ConfigError("guard.requestTimeoutMs must be >= 1");
  }

  return settings;
}

function resolveOutputSettings(
  value: unknown,
  env: NodeJS.ProcessEnv,
  overrides: ConfigOverrides
): OutputSettings {
  const output = asObject(value, "output") ?? {};
  const rawFormat = overrides.format ?? env.JIRAB_FORMAT ?? output.format ?? "auto";

  if (typeof rawFormat !== "string" || !OUTPUT_FORMATS.includes(rawFormat as OutputFormat)) {
    throw new ConfigError(`output.format must be one of: ${OUTPUT_FORMATS.join(", ")}`);
  }

  const maxColWidth = toInteger(env.JIRAB_MAX_COL_WIDTH ?? output.maxColWidth ?? 60, "output.maxColWidth");
  if (maxColWidth < 4) {
    throw new ConfigError("output.maxColWidth must be >= 4");
  }

  return { format: rawFormat as OutputFormat, maxColWidth };
}

function resolveAuditSettings(
  value: unknown,
  env: NodeJS.ProcessEnv,
  overrides: ConfigOverrides
): AuditSettings {
  const audit = asObject(value, "audit") ?? {};

  const overridePath = overrides.auditLog ?? envString(env, "JIRAB_AUDIT_LOG");
  const configuredPath = asString(audit.path, "audit.path") ?? null;
  const pathValue = overridePath ?? configuredPath;

  const explicitEnabled = audit.enabled;
  if (explicitEnabled !== undefined && typeof explicitEnabled !== "boolean") {
    throw new ConfigError("audit.enabled must be a boolean");
  }
  if (explicitEnabled === true && !pathValue) {
    throw new ConfigError("audit.enabled is true but audit.path is not set");
  }

  const enabled = overridePath ? true : explicitEnabled === false ? false : Boolean(pathValue);

  const maxBytes = toInteger(
    env.JIRAB_AUDIT_MAX_BYTES ?? audit.maxBytes ?? 10 * 1024 * 1024,
    "audit.maxBytes"
  );
  if (maxBytes < 0) {
    throw new ConfigError("audit.maxBytes must be >= 0");
  }

  return { enabled: enabled && Boolean(pathValue), path: pathValue, maxBytes };
}

function lookupEnv(
  env: NodeJS.ProcessEnv,
  name: unknown,
  field: string
): string | undefined {
  const key = asString(name, field);
  if (!key) return undefined;
  const value = env[key];
  return value === undefined || value === "" ? undefined : stripQuotes(value);
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1);
  }
  return value;
}

function pick(entries: Array<[string, string | undefined]>): {
  value?: string;
  source?: string;
} {
  for (const [source, value] of entries) {
    if (value !== undefined && value !== "") return { value, source };
  }
  return {};
}

function envString(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key];
  return value === undefined || value === "" ? undefined : stripQuotes(value);
}

function asObject(value: unknown, field: string): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ConfigError(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ConfigError(`${field} must be a string`);
  }
  return value;
}

function toInteger(value: unknown, field: string): number {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(parsed)) {
    throw new ConfigError(`${field} must be an integer (got ${JSON.stringify(value)})`);
  }
  return parsed;
}
