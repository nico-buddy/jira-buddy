export interface JiraUser {
  name?: string;
  key?: string;
  displayName?: string;
  emailAddress?: string;
  active?: boolean;
  timeZone?: string;
}

export interface JiraStatus {
  id?: string;
  name?: string;
  description?: string;
}

export interface JiraIssueType {
  id?: string;
  name?: string;
  subtask?: boolean;
}

export interface JiraPriority {
  id?: string;
  name?: string;
}

export interface JiraNamed {
  id?: string;
  name?: string;
}

export interface JiraAttachment {
  /** Jira 7.x omits `id` on GET /attachment/{id}; it is present inside issue fields. */
  id?: string;
  filename?: string;
  author?: JiraUser;
  created?: string;
  size?: number;
  mimeType?: string;
  content?: string;
}

export interface JiraComment {
  id: string;
  author?: JiraUser;
  body?: unknown;
  created?: string;
  updated?: string;
}

export interface JiraWorklog {
  id?: string;
  author?: JiraUser;
  updateAuthor?: JiraUser;
  comment?: unknown;
  created?: string;
  updated?: string;
  started?: string;
  timeSpent?: string;
  timeSpentSeconds?: number;
}

export interface JiraWorklogsResponse {
  startAt?: number;
  maxResults?: number;
  total?: number;
  worklogs?: JiraWorklog[];
}

export interface JiraIssueFields {
  summary?: string;
  description?: unknown;
  status?: JiraStatus;
  issuetype?: JiraIssueType;
  priority?: JiraPriority;
  assignee?: JiraUser | null;
  reporter?: JiraUser | null;
  created?: string;
  updated?: string;
  labels?: string[];
  components?: JiraNamed[];
  fixVersions?: JiraNamed[];
  resolution?: JiraNamed | null;
  attachment?: JiraAttachment[];
  parent?: { id?: string; key?: string } | null;
  [key: string]: unknown;
}

export interface JiraIssue {
  id: string;
  key: string;
  self?: string;
  fields: JiraIssueFields;
}

export interface JiraSearchResponse {
  startAt?: number;
  maxResults?: number;
  total?: number;
  issues?: JiraIssue[];
}

export interface JiraCommentsResponse {
  startAt?: number;
  maxResults?: number;
  total?: number;
  comments?: JiraComment[];
}

export interface JiraTransition {
  id: string;
  name?: string;
  to?: JiraStatus;
  hasScreen?: boolean;
  isGlobal?: boolean;
  isInitial?: boolean;
}

export interface JiraTransitionsResponse {
  transitions?: JiraTransition[];
}

export interface JiraServerInfo {
  baseUrl?: string;
  version?: string;
  versionNumbers?: number[];
  deploymentType?: string;
  buildNumber?: number;
  serverTitle?: string;
}

// --- 只读增强 ---

export interface JiraChangelogItem {
  field?: string;
  fieldtype?: string;
  from?: string | null;
  fromString?: string | null;
  to?: string | null;
  toString?: string | null;
}

export interface JiraHistoryEntry {
  id?: string;
  author?: JiraUser;
  created?: string;
  items?: JiraChangelogItem[];
}

export interface JiraChangelogResponse {
  startAt?: number;
  maxResults?: number;
  total?: number;
  histories?: JiraHistoryEntry[];
}

export interface JiraFilter {
  id?: string;
  name?: string;
  jql?: string;
  description?: string;
  owner?: JiraUser;
  favourite?: boolean;
  self?: string;
}

export interface JiraProject {
  id?: string;
  key?: string;
  name?: string;
  projectTypeKey?: string;
  lead?: JiraUser;
}

export interface JiraVersion {
  id?: string;
  name?: string;
  description?: string;
  archived?: boolean;
  released?: boolean;
  releaseDate?: string;
}

// --- 写操作返回 ---

export interface JiraCreateResponse {
  id?: string;
  key?: string;
  self?: string;
}

export interface JiraCommentCreateResponse {
  id?: string;
  author?: JiraUser;
  body?: unknown;
  created?: string;
}
