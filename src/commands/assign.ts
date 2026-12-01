import { writeResult } from "./write-result";
import type { CommandContext, CommandResult } from "./types";

export interface AssignOptions {
  issueKey: string;
  /** null = unassign ("--to none") */
  assignee: string | null;
  dryRun: boolean;
}

export async function runAssignCommand(
  ctx: CommandContext,
  options: AssignOptions
): Promise<CommandResult> {
  const body = options.assignee === null ? null : { name: options.assignee };
  const path = `/rest/api/2/issue/${encodeURIComponent(options.issueKey)}/assignee`;

  const result = options.dryRun
    ? undefined
    : await (async () => {
        await ctx.jira.assignIssue(options.issueKey, options.assignee);
        return { issueKey: options.issueKey, assignee: options.assignee, submitted: true };
      })();

  return writeResult({
    command: "assign",
    target: options.issueKey,
    operation: "issue.assign",
    method: "PUT",
    path,
    body,
    dryRun: options.dryRun,
    result,
  });
}
