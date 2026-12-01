import { writeResult } from "./write-result";
import type { CommandContext, CommandResult } from "./types";

export interface TransitionOptions {
  issueKey: string;
  transitionId: string;
  comment?: string;
  dryRun: boolean;
}

export async function runTransitionCommand(
  ctx: CommandContext,
  options: TransitionOptions
): Promise<CommandResult> {
  const body = {
    transition: { id: options.transitionId },
    ...(options.comment ? { comment: { body: options.comment } } : {}),
  };
  const path = `/rest/api/2/issue/${encodeURIComponent(options.issueKey)}/transitions`;

  const result = options.dryRun
    ? undefined
    : await (async () => {
        await ctx.jira.transitionIssue(options.issueKey, options.transitionId, options.comment);
        return { issueKey: options.issueKey, transitionId: options.transitionId, submitted: true };
      })();

  return writeResult({
    command: "transition",
    target: options.issueKey,
    operation: "issue.transition",
    method: "POST",
    path,
    body,
    dryRun: options.dryRun,
    result,
  });
}
