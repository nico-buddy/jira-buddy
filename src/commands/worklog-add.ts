import { writeResult } from "./write-result";
import type { CommandContext, CommandResult } from "./types";

export interface AddWorklogOptions {
  issueKey: string;
  timeSpent: string;
  comment?: string;
  started?: string;
  dryRun: boolean;
}

export async function runAddWorklogCommand(
  ctx: CommandContext,
  options: AddWorklogOptions
): Promise<CommandResult> {
  const body: Record<string, unknown> = { timeSpent: options.timeSpent };
  if (options.comment) body.comment = options.comment;
  if (options.started) body.started = options.started;

  const path = `/rest/api/2/issue/${encodeURIComponent(options.issueKey)}/worklog`;
  const result = options.dryRun
    ? undefined
    : await ctx.jira.addWorklog(options.issueKey, body);

  return writeResult({
    command: "worklog-add",
    target: options.issueKey,
    operation: "worklog.add",
    method: "POST",
    path,
    body,
    dryRun: options.dryRun,
    result,
  });
}
