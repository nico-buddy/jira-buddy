import { userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export async function runProjectsCommand(ctx: CommandContext): Promise<CommandResult> {
  const projects = await ctx.jira.projects();
  return {
    data: { count: projects.length, projects },
    table: {
      columns: [{ name: "KEY" }, { name: "NAME" }, { name: "TYPE" }, { name: "LEAD" }],
      rows: projects.map((project) => ({
        KEY: project.key ?? "",
        NAME: project.name ?? "",
        TYPE: project.projectTypeKey ?? "",
        LEAD: userName(project.lead, ""),
      })),
    },
  };
}
