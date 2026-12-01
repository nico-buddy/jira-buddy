import type { CommandContext, CommandResult } from "./types";

export interface VersionsOptions {
  projectKey: string;
}

export async function runVersionsCommand(
  ctx: CommandContext,
  options: VersionsOptions
): Promise<CommandResult> {
  const versions = await ctx.jira.versions(options.projectKey);
  return {
    data: { projectKey: options.projectKey, count: versions.length, versions },
    table: {
      columns: [{ name: "NAME" }, { name: "RELEASED" }, { name: "ARCHIVED" }, { name: "DATE" }],
      rows: versions.map((version) => ({
        NAME: version.name ?? "",
        RELEASED: version.released === undefined ? "" : String(version.released),
        ARCHIVED: version.archived === undefined ? "" : String(version.archived),
        DATE: version.releaseDate ?? "",
      })),
    },
  };
}
