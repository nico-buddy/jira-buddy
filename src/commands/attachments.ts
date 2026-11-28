import { formatBytes, userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface AttachmentsOptions {
  issueKey: string;
}

export async function runAttachmentsCommand(
  ctx: CommandContext,
  options: AttachmentsOptions
): Promise<CommandResult> {
  const issue = await ctx.jira.getIssue(options.issueKey, ["summary", "status", "attachment"]);
  const attachments = issue.fields?.attachment ?? [];

  return {
    data: {
      issueKey: issue.key,
      summary: issue.fields?.summary ?? "",
      status: issue.fields?.status?.name ?? "",
      count: attachments.length,
      attachments,
    },
    table: {
      columns: [
        { name: "ID" },
        { name: "FILENAME" },
        { name: "MIME" },
        { name: "SIZE", numeric: true },
        { name: "CREATED" },
        { name: "AUTHOR" },
      ],
      rows: attachments.map((attachment) => ({
        ID: attachment.id,
        FILENAME: attachment.filename ?? "",
        MIME: attachment.mimeType ?? "",
        SIZE: formatBytes(attachment.size),
        CREATED: attachment.created ?? "",
        AUTHOR: userName(attachment.author, ""),
      })),
    },
    warnings:
      attachments.length === 0
        ? [`${options.issueKey} has no attachments`]
        : undefined,
  };
}
