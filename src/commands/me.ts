import type { CommandContext, CommandResult } from "./types";

export async function runMeCommand(ctx: CommandContext): Promise<CommandResult> {
  const user = await ctx.jira.myself();

  return {
    data: { user },
    detail: [
      { label: "Name", value: user.name ?? "" },
      { label: "Display name", value: user.displayName ?? "" },
      { label: "Email", value: user.emailAddress ?? "" },
      { label: "Active", value: user.active === undefined ? "" : String(user.active) },
      { label: "Time zone", value: user.timeZone ?? "" },
    ],
  };
}
