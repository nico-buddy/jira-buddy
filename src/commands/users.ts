import { userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface UsersOptions {
  query: string;
  limit: number;
}

export async function runUsersCommand(
  ctx: CommandContext,
  options: UsersOptions
): Promise<CommandResult> {
  const users = await ctx.jira.users(options.query, options.limit);
  return {
    data: { query: options.query, count: users.length, users },
    table: {
      columns: [{ name: "NAME" }, { name: "DISPLAY" }, { name: "EMAIL" }, { name: "ACTIVE" }],
      rows: users.map((user) => ({
        NAME: user.name ?? user.key ?? "",
        DISPLAY: userName(user, ""),
        EMAIL: user.emailAddress ?? "",
        ACTIVE: user.active === undefined ? "" : String(user.active),
      })),
    },
  };
}
