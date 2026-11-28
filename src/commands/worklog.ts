import { textOf, userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface WorklogOptions {
  issueKey: string;
  limit: number;
  startAt: number;
}

export async function runWorklogCommand(
  ctx: CommandContext,
  options: WorklogOptions
): Promise<CommandResult> {
  const response = await ctx.jira.worklogs(options.issueKey, options.startAt, options.limit);
  const worklogs = response.worklogs ?? [];
  const total = response.total ?? worklogs.length;
  const startAt = response.startAt ?? options.startAt;

  const warnings: string[] = [];
  if (total > startAt + worklogs.length) {
    warnings.push(
      `showing ${worklogs.length} of ${total} worklogs; use --start ${startAt + worklogs.length} to page`
    );
  }

  return {
    data: {
      issueKey: options.issueKey,
      startAt,
      maxResults: response.maxResults ?? options.limit,
      total,
      count: worklogs.length,
      worklogs,
    },
    table: {
      columns: [
        { name: "ID" },
        { name: "AUTHOR" },
        { name: "STARTED" },
        { name: "TIME" },
        { name: "CREATED" },
        { name: "COMMENT" },
      ],
      rows: worklogs.map((worklog) => ({
        ID: worklog.id ?? "",
        AUTHOR: userName(worklog.author, "Unknown"),
        STARTED: worklog.started ?? "",
        TIME: worklog.timeSpent ?? "",
        CREATED: worklog.created ?? "",
        COMMENT: textOf(worklog.comment),
      })),
    },
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}
