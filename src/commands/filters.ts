import { userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export async function runFiltersCommand(ctx: CommandContext): Promise<CommandResult> {
  const filters = await ctx.jira.filters();
  return {
    data: { count: filters.length, filters },
    table: {
      columns: [{ name: "ID" }, { name: "NAME" }, { name: "OWNER" }, { name: "JQL" }],
      rows: filters.map((filter) => ({
        ID: filter.id ?? "",
        NAME: filter.name ?? "",
        OWNER: userName(filter.owner, ""),
        JQL: filter.jql ?? "",
      })),
    },
  };
}
