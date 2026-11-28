import { resolveConfigPath } from "../config/config";
import { ConfigError, UsageError } from "../errors";

export interface ConfigCommandOptions {
  args: string[];
  configPath?: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

export interface ConfigCommandResult {
  data: Record<string, unknown>;
  message: string;
}

export function runConfigCommand(options: ConfigCommandOptions): ConfigCommandResult {
  const action = options.args[0];

  if (!action) {
    throw new UsageError("Usage: jirab config path");
  }
  if (action !== "path") {
    throw new UsageError(`Unknown config action "${action}". Use path.`);
  }
  if (options.args.length !== 1) {
    throw new UsageError("Usage: jirab config path");
  }

  const configPath = resolveConfigPath({
    configPath: options.configPath,
    env: options.env,
    cwd: options.cwd,
    homeDir: options.homeDir,
    platform: options.platform,
  });

  if (!configPath) {
    throw new ConfigError("No config file found. Create jirab.config.json or set JIRAB_CONFIG.");
  }

  return {
    data: { ok: true, command: "config", action: "path", configPath },
    message: configPath,
  };
}
