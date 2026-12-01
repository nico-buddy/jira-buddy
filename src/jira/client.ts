import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import type { ResolvedConfig, JiraAuth } from "../config/config";
import {
  JiraConnectionError,
  JiraHttpError,
  JiraTimeoutError,
} from "../errors";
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
} from "./types";

export interface SearchParams {
  jql: string;
  fields?: string[];
  limit: number;
  startAt: number;
  /** Optional Jira expand fields, e.g. "changelog". */
  expand?: string;
}

export interface DownloadedAttachment {
  path: string;
  bytes: number;
  mimeType: string;
}

export interface WriteAudit {
  command: string;
  operation: string;
  target: string;
  payload: Record<string, unknown>;
  dryRun: boolean;
}

export interface JiraClient {
  serverInfo(): Promise<JiraServerInfo>;
  myself(): Promise<JiraUser>;
  getIssue(issueKey: string, fields?: string[]): Promise<JiraIssue>;
  search(params: SearchParams): Promise<JiraSearchResponse>;
  comments(issueKey: string, startAt: number, limit: number): Promise<JiraCommentsResponse>;
  worklogs(issueKey: string, startAt: number, limit: number): Promise<JiraWorklogsResponse>;
  transitions(issueKey: string): Promise<JiraTransitionsResponse>;
  attachment(attachmentId: string): Promise<JiraAttachment>;
  downloadAttachment(attachment: JiraAttachment, destination: string, options?: { force?: boolean }): Promise<DownloadedAttachment>;

  // 只读增强
  changelog(issueKey: string, startAt: number, limit: number): Promise<JiraChangelogResponse>;
  filters(): Promise<JiraFilter[]>;
  projects(): Promise<JiraProject[]>;
  users(query: string, limit: number): Promise<JiraUser[]>;
  versions(projectKey: string): Promise<JiraVersion[]>;

  // 写操作（命令层负责 dry-run 闸门与权限校验；这里只发真实请求）
  createIssue(fields: Record<string, unknown>): Promise<JiraCreateResponse>;
  transitionIssue(issueKey: string, transitionId: string, comment?: string): Promise<void>;
  addComment(issueKey: string, body: string): Promise<JiraCommentCreateResponse>;
  assignIssue(issueKey: string, assignee: string | null): Promise<void>;
  addWorklog(issueKey: string, body: Record<string, unknown>): Promise<unknown>;
}

export function createJiraClient(config: ResolvedConfig): JiraClient {
  const baseUrl = config.baseUrl;
  const authorization = authorizationHeader(config.auth);
  const timeoutMs = config.guard.requestTimeoutMs;
  const maxAttachmentBytes = config.guard.maxAttachmentBytes;

  async function request<T>(
    requestPath: string,
    init: { method?: string; body?: unknown; accept?: string } = {}
  ): Promise<T> {
    const method = init.method ?? "GET";
    const url = `${baseUrl}${requestPath}`;
    const operation = `Jira request ${method} ${requestPath}`;

    return withTimeout(url, operation, async (signal) => {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: authorization,
          Accept: init.accept ?? "application/json",
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal,
      });

      if (!response.ok) {
        throw await toHttpError(response, method, requestPath);
      }
      if (response.status === 204) {
        return undefined as T;
      }

      const text = await response.text();
      if (!text.trim()) return undefined as T;

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("json")) {
        throw new JiraHttpError(
          response.status,
          response.statusText,
          method,
          requestPath,
          `expected JSON but received ${contentType || "an unknown content type"}; ` +
            "the server may be redirecting to a login page, check the credentials"
        );
      }

      try {
        return JSON.parse(text) as T;
      } catch {
        throw new JiraHttpError(
          response.status,
          response.statusText,
          method,
          requestPath,
          "response is not valid JSON"
        );
      }
    });
  }

  /** 超时必须覆盖到 body 读取完成，而不能只等响应头返回。 */
  async function withTimeout<T>(
    url: string,
    operation: string,
    run: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await run(controller.signal);
    } catch (err) {
      if (isAbortError(err)) {
        throw new JiraTimeoutError(`${operation} timed out after ${timeoutMs}ms`, url);
      }
      if (
        err instanceof JiraHttpError ||
        err instanceof JiraTimeoutError ||
        err instanceof JiraConnectionError
      ) {
        throw err;
      }
      // Node system errors (ENOENT, EEXIST, EACCES, ...) carry a `code` and
      // are thrown by fs operations. Pass them through unchanged so callers
      // can branch on the code — wrapping them as JiraConnectionError would
      // erase the errno and break error handling in the caller.
      if (typeof err === "object" && err !== null && typeof (err as NodeJS.ErrnoException).code === "string") {
        throw err;
      }
      throw new JiraConnectionError(`${operation} failed: ${networkMessage(err)}`, url);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    serverInfo() {
      return request<JiraServerInfo>("/rest/api/2/serverInfo");
    },

    myself() {
      return request<JiraUser>("/rest/api/2/myself");
    },

    getIssue(issueKey, fields) {
      const query = fields && fields.length > 0
        ? `?fields=${encodeURIComponent(fields.join(","))}`
        : "";
      return request<JiraIssue>(`/rest/api/2/issue/${encodeURIComponent(issueKey)}${query}`);
    },

    search({ jql, fields, limit, startAt, expand }) {
      return request<JiraSearchResponse>("/rest/api/2/search", {
        method: "POST",
        body: {
          jql,
          fields,
          maxResults: limit,
          startAt,
          ...(expand ? { expand } : {}),
        },
      });
    },

    comments(issueKey, startAt, limit) {
      const query = new URLSearchParams({
        startAt: String(startAt),
        maxResults: String(limit),
      });
      return request<JiraCommentsResponse>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/comment?${query.toString()}`
      );
    },

    worklogs(issueKey, startAt, limit) {
      const query = new URLSearchParams({
        startAt: String(startAt),
        maxResults: String(limit),
      });
      return request<JiraWorklogsResponse>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/worklog?${query.toString()}`
      );
    },

    transitions(issueKey) {
      return request<JiraTransitionsResponse>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/transitions`
      );
    },

    attachment(attachmentId) {
      return request<JiraAttachment>(`/rest/api/2/attachment/${encodeURIComponent(attachmentId)}`);
    },

    // --- 只读增强 ---

    changelog(issueKey, startAt, limit) {
      const query = new URLSearchParams({
        startAt: String(startAt),
        maxResults: String(limit),
      });
      return request<JiraChangelogResponse>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/changelog?${query.toString()}`
      );
    },

    filters() {
      return request<JiraFilter[]>("/rest/api/2/filter/favourite");
    },

    projects() {
      return request<JiraProject[]>("/rest/api/2/project");
    },

    users(query, limit) {
      const params = new URLSearchParams({ username: query, maxResults: String(limit) });
      return request<JiraUser[]>(`/rest/api/2/user/search?${params.toString()}`);
    },

    versions(projectKey) {
      return request<JiraVersion[]>(
        `/rest/api/2/project/${encodeURIComponent(projectKey)}/versions`
      );
    },

    // --- 写操作 ---

    createIssue(fields) {
      return request<JiraCreateResponse>("/rest/api/2/issue", {
        method: "POST",
        body: { fields },
      });
    },

    transitionIssue(issueKey, transitionId, comment) {
      return request<void>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/transitions`,
        {
          method: "POST",
          body: {
            transition: { id: transitionId },
            ...(comment ? { comment: { body: comment } } : {}),
          },
        }
      );
    },

    addComment(issueKey, body) {
      return request<JiraCommentCreateResponse>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/comment`,
        { method: "POST", body: { body } }
      );
    },

    assignIssue(issueKey, assignee) {
      return request<void>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/assignee`,
        { method: "PUT", body: assignee === null ? null : { name: assignee } }
      );
    },

    addWorklog(issueKey, body) {
      return request<unknown>(
        `/rest/api/2/issue/${encodeURIComponent(issueKey)}/worklog`,
        { method: "POST", body }
      );
    },

    async downloadAttachment(attachment, destination, options) {
      const contentUrl = resolveContentUrl(attachment, baseUrl);
      const contentPath = new URL(contentUrl).pathname;
      const operation = `Jira attachment download (${
        attachment.filename ?? attachment.id ?? "attachment"
      })`;
      // 只向 Jira 自身的 origin 发送凭据，避免被伪造的 content URL 带到外部主机
      const sameOrigin = new URL(contentUrl).origin === new URL(baseUrl).origin;
      const force = options?.force ?? false;

      return withTimeout(contentUrl, operation, async (signal) => {
        const response = await fetch(contentUrl, {
          method: "GET",
          headers: sameOrigin
            ? { Authorization: authorization, Accept: "*/*" }
            : { Accept: "*/*" },
          signal,
        });

        if (!response.ok) {
          throw await toHttpError(response, "GET", contentPath);
        }

        const responseType = response.headers.get("content-type") ?? "";
        if (/^text\/html/i.test(responseType) && !/html/i.test(attachment.mimeType ?? "")) {
          await response.body?.cancel().catch(() => {});
          throw new JiraHttpError(
            response.status,
            response.statusText,
            "GET",
            contentPath,
            "server returned an HTML page instead of the file; " +
              "this usually means the session expired or the credentials are not accepted"
          );
        }

        const declared = Number(response.headers.get("content-length"));
        if (Number.isFinite(declared) && declared > maxAttachmentBytes) {
          await response.body?.cancel().catch(() => {});
          throw new JiraHttpError(
            response.status,
            response.statusText,
            "GET",
            contentPath,
            `attachment is ${declared} bytes, above the ${maxAttachmentBytes} byte limit ` +
              "(raise guard.maxAttachmentBytes to allow it)"
          );
        }

        if (!response.body) {
          throw new JiraHttpError(
            response.status,
            response.statusText,
            "GET",
            contentPath,
            "response has no body"
          );
        }

        await mkdir(path.dirname(destination), { recursive: true });

        // Stream the response body to disk with a byte counter. Aborts and
        // deletes the partial file if the actual size exceeds the limit —
        // Content-Length can be missing or lie, so we count for real.
        const written = await streamToFile(response.body, destination, maxAttachmentBytes, signal, force);

        if (written.exceeded) {
          throw new JiraHttpError(
            response.status,
            response.statusText,
            "GET",
            contentPath,
            `attachment exceeded the ${maxAttachmentBytes} byte limit during download ` +
              "(raise guard.maxAttachmentBytes to allow it)"
          );
        }

        return {
          path: destination,
          bytes: written.bytes,
          mimeType: responseType || attachment.mimeType || "application/octet-stream",
        };
      });
    },
  };
}

function resolveContentUrl(attachment: JiraAttachment, baseUrl: string): string {
  const label = attachment.id ?? attachment.filename ?? "attachment";
  const requestPath = `/rest/api/2/attachment/${label}`;
  if (!attachment.content) {
    throw new JiraHttpError(0, "", "GET", requestPath, `attachment ${label} has no content URL`);
  }
  try {
    return new URL(attachment.content, `${baseUrl}/`).toString();
  } catch {
    throw new JiraHttpError(
      0,
      "",
      "GET",
      requestPath,
      `attachment ${label} has an invalid content URL`
    );
  }
}

function authorizationHeader(auth: JiraAuth): string {
  if (auth.kind === "token") return `Bearer ${auth.token}`;
  return `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}`;
}

async function toHttpError(
  response: Response,
  method: string,
  requestPath: string
): Promise<JiraHttpError> {
  let text = "";
  try {
    text = await response.text();
  } catch {
    text = "";
  }
  return new JiraHttpError(
    response.status,
    response.statusText,
    method,
    requestPath,
    jiraErrorDetail(text)
  );
}

/** Jira errors look like {"errorMessages":[...],"errors":{"field":"reason"}}. */
function jiraErrorDetail(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as {
      errorMessages?: unknown;
      errors?: unknown;
      message?: unknown;
    };
    const messages: string[] = [];
    if (Array.isArray(parsed.errorMessages)) {
      messages.push(...parsed.errorMessages.filter((item): item is string => typeof item === "string"));
    }
    if (parsed.errors && typeof parsed.errors === "object" && !Array.isArray(parsed.errors)) {
      for (const [field, reason] of Object.entries(parsed.errors as Record<string, unknown>)) {
        messages.push(`${field}: ${String(reason)}`);
      }
    }
    if (messages.length === 0 && typeof parsed.message === "string") {
      messages.push(parsed.message);
    }
    if (messages.length > 0) return messages.join("; ").slice(0, 500);
  } catch {
    // not JSON, fall through to the raw body
  }
  return trimmed.slice(0, 500);
}

/**
 * Stream a Web ReadableStream to a file on disk, counting bytes. If the total
 * exceeds maxBytes, stops writing, deletes the partial file, and returns
 * { exceeded: true }. This avoids buffering the whole attachment in memory.
 */
async function streamToFile(
  body: ReadableStream<Uint8Array>,
  destination: string,
  maxBytes: number,
  signal: AbortSignal,
  force: boolean
): Promise<{ bytes: number; exceeded: boolean }> {
  const reader = body.getReader();
  // wx = write-exclusive: atomically fails if the file already exists.
  // This closes the TOCTOU window that a separate existsSync check leaves open.
  const output = createWriteStream(destination, { signal, flags: force ? "w" : "wx" });
  let total = 0;
  let exceeded = false;
  let writeError: Error | null = null;

  // Set up finish/error listeners once, up front. We resolve on 'finish' or
  // 'close' (so a destroyed stream still settles) and reject on 'error'.
  // The reject value is captured into writeError via the catch below so that
  // errors from the stream (e.g. EEXIST from the wx flag) are not lost.
  const settled = new Promise<void>((resolve, reject) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const fail = (err: Error) => { if (!done) { done = true; reject(err); } };
    output.once("finish", finish);
    output.once("close", finish);
    output.once("error", fail);
  });

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;
      if (total > maxBytes) {
        exceeded = true;
        output.destroy();
        break;
      }

      if (!output.write(Buffer.from(value))) {
        // Wait for backpressure to clear, but bail if the stream errors
        // (e.g. EEXIST from the wx flag surfaces as an error event here).
        await new Promise<void>((resolve, reject) => {
          output.once("drain", resolve);
          output.once("error", reject);
        });
      }
    }
  } catch (err) {
    // Node fs streams emit error objects that may carry a `code` but are not
    // always instanceof Error on all Node versions. Preserve the original
    // object so its `code` survives, wrapping only genuine non-objects.
    if (err instanceof Error) {
      writeError = err;
    } else if (typeof err === "object" && err !== null) {
      // Wrap but copy enumerable errno-specific fields so callers can branch.
      const wrapped = new Error(String((err as { message?: unknown }).message ?? err));
      const code = (err as NodeJS.ErrnoException).code;
      if (typeof code === "string") (wrapped as NodeJS.ErrnoException).code = code;
      writeError = wrapped;
    } else {
      writeError = new Error(String(err));
    }
  } finally {
    reader.releaseLock();
    if (!output.destroyed) {
      output.end();
    }
    // Capture stream errors (EEXIST, write failures) into writeError so they
    // propagate. Swallow only when we already set exceeded or writeError.
    await settled.catch((err: unknown) => {
      if (!writeError && !exceeded) {
        if (err instanceof Error) {
          writeError = err;
        } else if (typeof err === "object" && err !== null) {
          const wrapped = new Error(String((err as { message?: unknown }).message ?? err));
          const code = (err as NodeJS.ErrnoException).code;
          if (typeof code === "string") (wrapped as NodeJS.ErrnoException).code = code;
          writeError = wrapped;
        } else {
          writeError = new Error(String(err));
        }
      }
    });
  }

  if (exceeded) {
    await rm(destination, { force: true }).catch(() => {});
    return { bytes: total, exceeded: true };
  }

  if (writeError) throw writeError;

  return { bytes: total, exceeded: false };
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

function networkMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as { cause?: { message?: unknown; code?: unknown } }).cause;
  if (cause) {
    if (typeof cause.code === "string" && cause.code) return cause.code;
    if (typeof cause.message === "string" && cause.message) return cause.message;
  }
  return err.message;
}
