import type { CommandContext, CommandResult } from "./types";

export interface TransitionsOptions {
  issueKey: string;
}

export async function runTransitionsCommand(
  ctx: CommandContext,
  options: TransitionsOptions
): Promise<CommandResult> {
  const response = await ctx.jira.transitions(options.issueKey);
  const transitions = response.transitions ?? [];

  return {
    data: { issueKey: options.issueKey, count: transitions.length, transitions },
    table: {
      columns: [{ name: "ID" }, { name: "NAME" }, { name: "TO" }],
      rows: transitions.map((transition) => ({
        ID: transition.id,
        NAME: transition.name ?? "",
        TO: transition.to?.name ?? "",
      })),
    },
  };
}
