import { textOf, userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface CommentsOptions {
  issueKey: string;
  limit: number;
  startAt: number;
}

export async function runCommentsCommand(
  ctx: CommandContext,
  options: CommentsOptions
): Promise<CommandResult> {
  const response = await ctx.jira.comments(options.issueKey, options.startAt, options.limit);
  const comments = response.comments ?? [];
  const total = response.total ?? comments.length;
  const startAt = response.startAt ?? options.startAt;

  const warnings: string[] = [];
  if (total > startAt + comments.length) {
    warnings.push(
      `showing ${comments.length} of ${total} comments; use --start ${startAt + comments.length} to page`
    );
  }

  return {
    data: {
      issueKey: options.issueKey,
      startAt,
      maxResults: response.maxResults ?? options.limit,
      total,
      count: comments.length,
      comments,
    },
    table: {
      columns: [
        { name: "AUTHOR" },
        { name: "CREATED" },
        { name: "UPDATED" },
        { name: "BODY" },
      ],
      rows: comments.map((comment) => ({
        AUTHOR: userName(comment.author, "Unknown"),
        CREATED: comment.created ?? "",
        UPDATED: comment.updated ?? "",
        BODY: textOf(comment.body),
      })),
    },
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}
