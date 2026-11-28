import { textOf, userAccount, userName } from "../jira/shape";
import type { JiraComment, JiraIssue } from "../jira/types";
import type { DetailRow } from "../output/format";
import type { CommandContext, CommandResult } from "./types";

export const DEFAULT_ISSUE_FIELDS = [
  "summary",
  "description",
  "status",
  "issuetype",
  "priority",
  "assignee",
  "reporter",
  "created",
  "updated",
  "labels",
  "components",
  "fixVersions",
  "resolution",
  "attachment",
  "parent",
];

export interface IssueOptions {
  issueKey: string;
  fields?: string[];
  includeComments: boolean;
  commentLimit: number;
}

export async function runIssueCommand(
  ctx: CommandContext,
  options: IssueOptions
): Promise<CommandResult> {
  const fields = options.fields ?? DEFAULT_ISSUE_FIELDS;
  const issue = await ctx.jira.getIssue(options.issueKey, fields);

  let comments: JiraComment[] | undefined;
  if (options.includeComments) {
    const response = await ctx.jira.comments(options.issueKey, 0, options.commentLimit);
    comments = response.comments ?? [];
  }

  const detail = detailRows(issue, comments);

  return {
    data: comments ? { issue, comments } : { issue },
    detail,
  };
}

function detailRows(issue: JiraIssue, comments: JiraComment[] | undefined): DetailRow[] {
  const fields = issue.fields ?? {};
  const rows: DetailRow[] = [{ label: "Key", value: issue.key }];

  if (fields.summary !== undefined) {
    rows.push({ label: "Summary", value: fields.summary });
  }
  if (fields.issuetype !== undefined) {
    rows.push({ label: "Type", value: fields.issuetype?.name ?? "" });
  }
  if (fields.status !== undefined) {
    rows.push({ label: "Status", value: fields.status?.name ?? "" });
  }
  if (fields.priority !== undefined) {
    rows.push({ label: "Priority", value: fields.priority?.name ?? "" });
  }
  if (fields.assignee !== undefined) {
    rows.push({
      label: "Assignee",
      value: fields.assignee
        ? `${userName(fields.assignee)} (${userAccount(fields.assignee)})`
        : "Unassigned",
    });
  }
  if (fields.reporter !== undefined) {
    rows.push({
      label: "Reporter",
      value: fields.reporter
        ? `${userName(fields.reporter)} (${userAccount(fields.reporter)})`
        : "",
    });
  }
  if (fields.created !== undefined) {
    rows.push({ label: "Created", value: fields.created ?? "" });
  }
  if (fields.updated !== undefined) {
    rows.push({ label: "Updated", value: fields.updated ?? "" });
  }
  if (fields.resolution !== undefined) {
    rows.push({ label: "Resolution", value: fields.resolution?.name ?? "Unresolved" });
  }
  if (fields.parent !== undefined) {
    rows.push({ label: "Parent", value: fields.parent?.key ?? "" });
  }
  if (fields.labels !== undefined) {
    rows.push({ label: "Labels", value: (fields.labels ?? []).join(", ") });
  }
  if (fields.components !== undefined) {
    rows.push({ label: "Components", value: namesOf(fields.components) });
  }
  if (fields.fixVersions !== undefined) {
    rows.push({ label: "Fix versions", value: namesOf(fields.fixVersions) });
  }
  if (fields.attachment !== undefined) {
    const attachments = fields.attachment ?? [];
    rows.push({
      label: "Attachments",
      value:
        attachments.length === 0
          ? "none"
          : `${attachments.length}\n${attachments
              .map((item) => `${item.id}  ${item.filename ?? "(unnamed)"}`)
              .join("\n")}`,
    });
  }
  if (fields.description !== undefined) {
    rows.push({ label: "Description", value: textOf(fields.description) });
  }

  if (comments) {
    rows.push({
      label: "Comments",
      value:
        comments.length === 0
          ? "none"
          : comments.map((comment) => formatComment(comment)).join("\n\n"),
    });
  }

  return rows;
}

function namesOf(items: Array<{ name?: string }> | undefined): string {
  return (items ?? []).map((item) => item.name ?? "").filter(Boolean).join(", ");
}

function formatComment(comment: JiraComment): string {
  const author = userName(comment.author, "Unknown");
  const when = comment.created ?? "";
  return `${author} · ${when}\n${textOf(comment.body)}`;
}
