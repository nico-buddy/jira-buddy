import fs from "node:fs";
import path from "node:path";

import type { DownloadedAttachment, JiraClient, SearchParams } from "../../src/jira/client";
import type {
  JiraAttachment,
  JiraChangelogResponse,
  JiraCommentCreateResponse,
  JiraCommentsResponse,
  JiraCreateResponse,
  JiraFilter,
  JiraIssue,
  JiraProject,
  JiraSearchResponse,
  JiraServerInfo,
  JiraTransitionsResponse,
  JiraUser,
  JiraVersion,
  JiraWorklogsResponse,
} from "../../src/jira/types";

export const USER: JiraUser = {
  name: "alice",
  key: "alice",
  displayName: "Alice Chen",
  emailAddress: "alice@example.com",
  active: true,
  timeZone: "Asia/Shanghai",
};

export const ATTACHMENT: JiraAttachment = {
  id: "9001",
  filename: "screenshot.png",
  mimeType: "image/png",
  size: 2048,
  created: "2026-10-20T10:00:00.000+0800",
  author: USER,
  content: "http://jira.test/secure/attachment/9001/screenshot.png",
};

export const ISSUE: JiraIssue = {
  id: "10001",
  key: "DEMO-1",
  self: "http://jira.test/rest/api/2/issue/10001",
  fields: {
    summary: "Login fails on Safari",
    description: "Steps:\n1. open Safari\n2. try to log in",
    status: { name: "In Progress" },
    issuetype: { name: "Bug" },
    priority: { name: "High" },
    assignee: USER,
    reporter: { name: "bob", displayName: "Bob Li" },
    created: "2026-10-18T09:00:00.000+0800",
    updated: "2026-10-20T11:00:00.000+0800",
    labels: ["ui", "regression"],
    components: [{ name: "auth" }],
    fixVersions: [{ name: "v1.2" }],
    resolution: null,
    attachment: [ATTACHMENT],
    parent: null,
  },
};

export const COMMENTS: JiraCommentsResponse = {
  startAt: 0,
  maxResults: 50,
  total: 2,
  comments: [
    {
      id: "5001",
      author: USER,
      created: "2026-10-19T09:00:00.000+0800",
      updated: "2026-10-19T09:00:00.000+0800",
      body: "Reproduced on Safari 18.",
    },
    {
      id: "5002",
      author: { name: "bob", displayName: "Bob Li" },
      created: "2026-10-19T10:00:00.000+0800",
      updated: "2026-10-19T10:00:00.000+0800",
      body: "Attached a screenshot.",
    },
  ],
};

export const SEARCH: JiraSearchResponse = {
  startAt: 0,
  maxResults: 20,
  total: 2,
  issues: [
    ISSUE,
    {
      id: "10002",
      key: "DEMO-2",
      fields: {
        summary: "Export button missing",
        status: { name: "Open" },
        issuetype: { name: "Task" },
        priority: { name: "Medium" },
        assignee: null,
        updated: "2026-10-21T12:00:00.000+0800",
      },
    },
  ],
};

export const WORKLOGS: JiraWorklogsResponse = {
  startAt: 0,
  maxResults: 50,
  total: 2,
  worklogs: [
    {
      id: "7001",
      author: USER,
      started: "2026-10-20T09:00:00.000+0800",
      created: "2026-10-20T10:30:00.000+0800",
      timeSpent: "1h 30m",
      timeSpentSeconds: 5400,
      comment: "分析需求",
    },
    {
      id: "7002",
      author: { name: "bob", displayName: "Bob Li" },
      started: "2026-10-21T14:00:00.000+0800",
      created: "2026-10-21T14:30:00.000+0800",
      timeSpent: "30m",
      timeSpentSeconds: 1800,
      comment: "",
    },
  ],
};

export const TRANSITIONS: JiraTransitionsResponse = {
  transitions: [
    { id: "11", name: "Start Progress", to: { name: "In Progress" } },
    { id: "21", name: "Done", to: { name: "Done" } },
  ],
};

export const CHANGELOG: JiraChangelogResponse = {
  startAt: 0,
  maxResults: 20,
  total: 1,
  histories: [
    {
      id: "7001",
      author: USER,
      created: "2026-10-20T11:00:00.000+0800",
      items: [
        { field: "status", fromString: "Open", toString: "In Progress" },
      ],
    },
  ],
};

export const FILTERS: JiraFilter[] = [
  { id: "10000", name: "My open issues", jql: "assignee = currentUser()", owner: USER, favourite: true },
];

export const PROJECTS: JiraProject[] = [
  { id: "10000", key: "DEMO", name: "Demo Project", projectTypeKey: "software", lead: USER },
];

export const VERSIONS: JiraVersion[] = [
  { id: "10000", name: "v1.2", released: true, archived: false, releaseDate: "2026-10-01" },
];

export const SERVER_INFO: JiraServerInfo = {
  baseUrl: "http://jira.test",
  version: "8.20.10",
  versionNumbers: [8, 20, 10],
  deploymentType: "Server",
  serverTitle: "Jira",
};

export class FakeJira implements JiraClient {
  readonly calls: string[] = [];
  issue: JiraIssue = ISSUE;
  searchResponse: JiraSearchResponse = SEARCH;
  commentsResponse: JiraCommentsResponse = COMMENTS;
  worklogsResponse: JiraWorklogsResponse = WORKLOGS;
  transitionsResponse: JiraTransitionsResponse = TRANSITIONS;
  attachmentMeta: JiraAttachment = ATTACHMENT;
  serverInfoResponse: JiraServerInfo = SERVER_INFO;
  user: JiraUser = USER;
  failWith: Error | null = null;

  // 只读增强 / 写操作的返回值（测试可覆盖）
  changelogResponse: JiraChangelogResponse = CHANGELOG;
  filtersResponse: JiraFilter[] = FILTERS;
  projectsResponse: JiraProject[] = PROJECTS;
  usersResponse: JiraUser[] = [USER];
  versionsResponse: JiraVersion[] = VERSIONS;
  createResponse: JiraCreateResponse = { id: "20001", key: "DEMO-2" };
  commentResponse: JiraCommentCreateResponse = { id: "8001", author: USER, body: "ok", created: "2026-11-30T10:00:00.000+0800" };

  private check(operation: string): void {
    this.calls.push(operation);
    if (this.failWith) throw this.failWith;
  }

  async serverInfo(): Promise<JiraServerInfo> {
    this.check("serverInfo");
    return this.serverInfoResponse;
  }

  async myself(): Promise<JiraUser> {
    this.check("myself");
    return this.user;
  }

  async getIssue(issueKey: string, fields?: string[]): Promise<JiraIssue> {
    this.check(`getIssue:${issueKey}:${(fields ?? []).join(",")}`);
    if (!fields) return this.issue;

    const filtered: Record<string, unknown> = {};
    for (const name of fields) {
      if (Object.prototype.hasOwnProperty.call(this.issue.fields, name)) {
        filtered[name] = this.issue.fields[name];
      }
    }
    return { ...this.issue, fields: filtered };
  }

  async search(params: SearchParams): Promise<JiraSearchResponse> {
    this.check(`search:${params.jql}:${params.limit}:${params.startAt}${params.expand ? `:${params.expand}` : ""}`);
    return this.searchResponse;
  }

  async comments(issueKey: string, startAt: number, limit: number): Promise<JiraCommentsResponse> {
    this.check(`comments:${issueKey}:${startAt}:${limit}`);
    return this.commentsResponse;
  }

  async worklogs(issueKey: string, startAt: number, limit: number): Promise<JiraWorklogsResponse> {
    this.check(`worklogs:${issueKey}:${startAt}:${limit}`);
    return this.worklogsResponse;
  }

  async transitions(issueKey: string): Promise<JiraTransitionsResponse> {
    this.check(`transitions:${issueKey}`);
    return this.transitionsResponse;
  }

  async attachment(attachmentId: string): Promise<JiraAttachment> {
    this.check(`attachment:${attachmentId}`);
    return this.attachmentMeta;
  }

  async changelog(issueKey: string, startAt: number, limit: number): Promise<JiraChangelogResponse> {
    this.check(`changelog:${issueKey}:${startAt}:${limit}`);
    return this.changelogResponse;
  }

  async filters(): Promise<JiraFilter[]> {
    this.check("filters");
    return this.filtersResponse;
  }

  async projects(): Promise<JiraProject[]> {
    this.check("projects");
    return this.projectsResponse;
  }

  async users(query: string, limit: number): Promise<JiraUser[]> {
    this.check(`users:${query}:${limit}`);
    return this.usersResponse;
  }

  async versions(projectKey: string): Promise<JiraVersion[]> {
    this.check(`versions:${projectKey}`);
    return this.versionsResponse;
  }

  async createIssue(fields: Record<string, unknown>): Promise<JiraCreateResponse> {
    this.check(`create:${JSON.stringify(fields)}`);
    return this.createResponse;
  }

  async transitionIssue(issueKey: string, transitionId: string, comment?: string): Promise<void> {
    this.check(`transition:${issueKey}:${transitionId}:${comment ?? ""}`);
  }

  async addComment(issueKey: string, body: string): Promise<JiraCommentCreateResponse> {
    this.check(`addComment:${issueKey}:${body}`);
    return this.commentResponse;
  }

  async assignIssue(issueKey: string, assignee: string | null): Promise<void> {
    this.check(`assign:${issueKey}:${assignee ?? "none"}`);
  }

  async addWorklog(issueKey: string, body: Record<string, unknown>): Promise<unknown> {
    this.check(`addWorklog:${issueKey}:${JSON.stringify(body)}`);
    return { id: "9001" };
  }

  async downloadAttachment(
    attachment: JiraAttachment,
    destination: string,
    options?: { force?: boolean }
  ): Promise<DownloadedAttachment> {
    this.check(`download:${attachment.id}:${destination}`);
    const force = options?.force ?? false;
    // Mirror real client behavior: refuse to overwrite an existing file
    // unless force=true. Uses EEXIST so the attachment command's catch
    // turns it into a UsageError, matching the production path.
    if (!force && fs.existsSync(destination)) {
      const err = new Error(`EEXIST: file already exists, open '${destination}'`);
      (err as NodeJS.ErrnoException).code = "EEXIST";
      throw err;
    }
    const bytes = Buffer.from("fake-bytes");
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes);
    return { path: destination, bytes: bytes.byteLength, mimeType: "image/png" };
  }
}
