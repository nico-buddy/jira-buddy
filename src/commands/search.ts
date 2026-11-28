import { textOf, userName } from "../jira/shape";
import type { JiraIssue } from "../jira/types";
import type { CommandContext, CommandResult } from "./types";

export interface SearchOptions {
  jql: string;
  fields?: string[];
  limit: number;
  startAt: number;
  /** Optional Jira expand fields, e.g. "changelog". */
  expand?: string;
}

export async function runSearchCommand(
  ctx: CommandContext,
  options: SearchOptions
): Promise<CommandResult> {
  const fields = options.fields ?? ctx.config.defaultFields;
  const response = await ctx.jira.search({
    jql: options.jql,
    fields,
    limit: options.limit,
    startAt: options.startAt,
    expand: options.expand,
  });

  const issues = response.issues ?? [];
  const total = response.total ?? issues.length;
  const startAt = response.startAt ?? options.startAt;

  const warnings: string[] = [];
  if (total > startAt + issues.length) {
    warnings.push(
      `showing ${issues.length} of ${total} matches; use --start ${startAt + issues.length} to page`
    );
  }

  return {
    data: {
      jql: options.jql,
      fields,
      startAt,
      maxResults: response.maxResults ?? options.limit,
      total,
      count: issues.length,
      issues,
    },
    table: {
      columns: tableColumns(fields),
      rows: issues.map((issue) => rowOf(issue, fields)),
    },
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

/** Known field → table column mappings. Unknown requested fields get a raw column. */
const FIELD_COLUMNS: Array<{ name: string; field: string; render: (v: unknown) => string }> = [
  { name: "TYPE",     field: "issuetype", render: (v) => nameOf(v) },
  { name: "STATUS",   field: "status",    render: (v) => nameOf(v) },
  { name: "PRIORITY", field: "priority",  render: (v) => nameOf(v) },
  { name: "ASSIGNEE", field: "assignee",  render: (v) => userName(v as JiraIssue["fields"]["assignee"]) },
  { name: "UPDATED",  field: "updated",   render: (v) => String(v ?? "") },
  { name: "SUMMARY",  field: "summary",   render: (v) => String(v ?? "") },
];

const KNOWN_FIELDS: ReadonlySet<string> = new Set(FIELD_COLUMNS.map((col) => col.field));

function tableColumns(fields: string[]): Array<{ name: string }> {
  const requested = new Set(fields);
  const known = FIELD_COLUMNS.filter((col) => requested.has(col.field)).map((col) => ({ name: col.name }));
  // Extra columns for requested fields not in the known map (e.g. customfield_*).
  const extra = fields
    .filter((f) => !KNOWN_FIELDS.has(f))
    .map((f) => ({ name: f.toUpperCase() }));
  return [{ name: "KEY" }, ...known, ...extra];
}

function rowOf(issue: JiraIssue, requestedFields: string[]): Record<string, unknown> {
  const fields = issue.fields ?? {};
  const row: Record<string, unknown> = { KEY: issue.key };

  for (const col of FIELD_COLUMNS) {
    if (requestedFields.includes(col.field)) {
      row[col.name] = col.render(fields[col.field]);
    }
  }

  // Raw values for unknown requested fields.
  for (const f of requestedFields) {
    if (!KNOWN_FIELDS.has(f)) {
      row[f.toUpperCase()] = textOf(fields[f]);
    }
  }

  return row;
}

function nameOf(value: unknown): string {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: unknown }).name ?? "");
  }
  return "";
}
