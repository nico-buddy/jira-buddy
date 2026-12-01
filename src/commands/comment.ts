import { writeResult } from "./write-result";
import type { CommandContext, CommandResult } from "./types";

export interface AddCommentOptions {
  issueKey: string;
  body: string;
  dryRun: boolean;
}

export async function runAddCommentCommand(
  ctx: CommandContext,
  options: AddCommentOptions
): Promise<CommandResult> {
  const body = { body: options.body };
  const path = `/rest/api/2/issue/${encodeURIComponent(options.issueKey)}/comment`;
  const result = options.dryRun
    ? undefined
    : await ctx.jira.addComment(options.issueKey, options.body);

  return writeResult({
    command: "comment",
    target: options.issueKey,
    operation: "issue.comment",
    method: "POST",
    path,
    body,
    dryRun: options.dryRun,
    result,
  });
}
