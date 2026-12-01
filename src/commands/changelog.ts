import { userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface ChangelogOptions {
  issueKey: string;
  limit: number;
  startAt: number;
}

export async function runChangelogCommand(
  ctx: CommandContext,
  options: ChangelogOptions
): Promise<CommandResult> {
  const response = await ctx.jira.changelog(options.issueKey, options.startAt, options.limit);
  const histories = response.histories ?? [];
  const total = response.total ?? histories.length;
  const startAt = response.startAt ?? options.startAt;

  const warnings: string[] = [];
  if (total > startAt + histories.length) {
    warnings.push(
      `showing ${histories.length} of ${total} history entries; use --start ${startAt + histories.length} to page`
    );
  }

  return {
    data: {
      issueKey: options.issueKey,
      startAt,
      maxResults: response.maxResults ?? options.limit,
      total,
      count: histories.length,
      histories,
    },
    table: {
      columns: [{ name: "CREATED" }, { name: "AUTHOR" }, { name: "CHANGES" }],
      rows: histories.map((entry) => ({
        CREATED: entry.created ?? "",
        AUTHOR: userName(entry.author, "Unknown"),
        CHANGES: (entry.items ?? [])
          .map((item) => `${item.field ?? "?"}: ${String(item.fromString ?? item.from ?? "")} → ${String(item.toString ?? item.to ?? "")}`)
          .join("; "),
      })),
    },
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}
