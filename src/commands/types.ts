import type { ResolvedConfig } from "../config/config";
import type { JiraClient } from "../jira/client";
import type { DetailRow, TableData } from "../output/format";

export interface CommandContext {
  config: ResolvedConfig;
  jira: JiraClient;
}

export interface CommandResult {
  data: unknown;
  table?: TableData;
  detail?: DetailRow[];
  warnings?: string[];
  exitCode?: number;
}
