import { writeResult } from "./write-result";
import type { CommandContext, CommandResult } from "./types";

export interface CreateOptions {
  project: string;
  issueType: string;
  summary: string;
  description?: string;
  priority?: string;
  assignee?: string;
  labels?: string[];
  dryRun: boolean;
}

export async function runCreateCommand(
  ctx: CommandContext,
  options: CreateOptions
): Promise<CommandResult> {
  const fields: Record<string, unknown> = {
    project: { key: options.project },
    issuetype: { name: options.issueType },
    summary: options.summary,
  };
  if (options.description) fields.description = options.description;
  if (options.priority) fields.priority = { name: options.priority };
  if (options.assignee) fields.assignee = { name: options.assignee };
  if (options.labels && options.labels.length > 0) fields.labels = options.labels;

  const result = options.dryRun
    ? undefined
    : await ctx.jira.createIssue(fields);

  return writeResult({
    command: "create",
    target: options.project,
    operation: "issue.create",
    method: "POST",
    path: "/rest/api/2/issue",
    body: { fields },
    dryRun: options.dryRun,
    result,
  });
}
