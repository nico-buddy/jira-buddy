import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadConfig, type ResolvedConfig } from "../../src/config/config";
import { JiraConnectionError, JiraHttpError, JiraTimeoutError } from "../../src/errors";
import { createJiraClient } from "../../src/jira/client";
import { ATTACHMENT } from "../helpers/fake-jira";

const tempDirs: string[] = [];
const originalFetch = global.fetch;

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jirab-client-"));
  tempDirs.push(dir);
  return dir;
}

function makeConfig(env: NodeJS.ProcessEnv = {}): ResolvedConfig {
  const dir = tempDir();
  return loadConfig(
    {},
    {
      env: { JIRAB_BASE_URL: "http://jira.test", JIRAB_TOKEN: "tok", ...env },
      cwd: dir,
      homeDir: dir,
      platform: "linux",
    }
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  global.fetch = originalFetch;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("createJiraClient", () => {
  test("posts a JQL search with a bearer token", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ startAt: 0, maxResults: 5, total: 0, issues: [] })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const client = createJiraClient(makeConfig());
    const result = await client.search({
      jql: "project = DEMO",
      fields: ["summary"],
      limit: 5,
      startAt: 10,
    });

    expect(result.total).toBe(0);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://jira.test/rest/api/2/search");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer tok",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      jql: "project = DEMO",
      fields: ["summary"],
      maxResults: 5,
      startAt: 10,
    });
  });

  test("includes expand in the POST body when provided", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ startAt: 0, maxResults: 5, total: 0, issues: [] })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const client = createJiraClient(makeConfig());
    await client.search({
      jql: "key = DEMO-1",
      fields: ["summary"],
      limit: 5,
      startAt: 0,
      expand: "changelog",
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body.expand).toBe("changelog");
  });

  test("omits expand from the POST body when undefined", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ startAt: 0, maxResults: 5, total: 0, issues: [] })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const client = createJiraClient(makeConfig());
    await client.search({
      jql: "key = DEMO-1",
      fields: ["summary"],
      limit: 5,
      startAt: 0,
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body).not.toHaveProperty("expand");
  });

  test("uses basic auth when username and password are configured", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ name: "alice" })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const config = makeConfig({ JIRAB_TOKEN: undefined, JIRAB_USERNAME: "alice", JIRAB_PASSWORD: "p@ss" });
    await createJiraClient(config).myself();

    const [, init] = fetchMock.mock.calls[0];
    const expected = `Basic ${Buffer.from("alice:p@ss").toString("base64")}`;
    expect(init?.headers).toMatchObject({ Authorization: expected });
  });

  test("encodes the issue key and requested fields", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ id: "1", key: "DEMO-1", fields: {} })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const client = createJiraClient(makeConfig());
    await client.getIssue("DEMO-1", ["summary", "status"]);

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://jira.test/rest/api/2/issue/DEMO-1?fields=summary%2Cstatus"
    );
  });

  test("requests worklogs with pagination", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ startAt: 20, maxResults: 10, total: 21, worklogs: [] })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await createJiraClient(makeConfig()).worklogs("DEMO-1", 20, 10);

    expect(result.total).toBe(21);
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe("http://jira.test/rest/api/2/issue/DEMO-1/worklog?startAt=20&maxResults=10");
  });

  test("turns a Jira error payload into a readable HTTP error", async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse({ errorMessages: ["Issue does not exist"] }, 404)
    ) as unknown as typeof fetch;

    const client = createJiraClient(makeConfig());
    const error = await client.getIssue("DEMO-404").catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraHttpError);
    expect((error as JiraHttpError).status).toBe(404);
    expect((error as Error).message).toContain("Issue does not exist");
  });

  test("rejects a non-JSON success response (login redirect)", async () => {
    global.fetch = jest.fn(async () =>
      new Response("<html>login</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    ) as unknown as typeof fetch;

    const error = await createJiraClient(makeConfig()).myself().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraHttpError);
    expect((error as Error).message).toMatch(/login page/);
  });

  test("maps aborts to a timeout error", async () => {
    global.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        })
    ) as unknown as typeof fetch;

    const client = createJiraClient(makeConfig({ JIRAB_REQUEST_TIMEOUT_MS: "20" }));
    const error = await client.myself().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraTimeoutError);
    expect((error as Error).message).toContain("timed out after 20ms");
  });

  test("maps network failures to a connection error", async () => {
    global.fetch = jest.fn(async () => {
      const error = new TypeError("fetch failed");
      (error as Error & { cause?: unknown }).cause = { code: "ECONNREFUSED" };
      throw error;
    }) as unknown as typeof fetch;

    const error = await createJiraClient(makeConfig()).myself().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraConnectionError);
    expect((error as Error).message).toContain("ECONNREFUSED");
  });

  test("downloads an attachment to disk", async () => {
    const body = Buffer.from("png-bytes");
    global.fetch = jest.fn(async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.byteLength) },
      })
    ) as unknown as typeof fetch;

    const dir = tempDir();
    const destination = path.join(dir, "nested", "shot.png");
    const result = await createJiraClient(makeConfig()).downloadAttachment(ATTACHMENT, destination);

    expect(result.bytes).toBe(body.byteLength);
    expect(result.mimeType).toBe("image/png");
    expect(fs.readFileSync(destination)).toEqual(body);
  });

  test("rejects an HTML page disguised as an attachment", async () => {
    global.fetch = jest.fn(async () =>
      new Response("<html>login</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    ) as unknown as typeof fetch;

    const error = await createJiraClient(makeConfig())
      .downloadAttachment(ATTACHMENT, path.join(tempDir(), "shot.png"))
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraHttpError);
    expect((error as Error).message).toMatch(/HTML page/);
  });

  test("resolves a relative attachment content URL against the base URL", async () => {
    const body = Buffer.from("abc");
    const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => {
      expect(url).toBe("http://jira.test/secure/9/a.png");
      return new Response(body, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const attachment = { ...ATTACHMENT, content: "/secure/9/a.png" };
    const destination = path.join(tempDir(), "shot.png");
    const result = await createJiraClient(makeConfig()).downloadAttachment(attachment, destination);

    expect(result.bytes).toBe(3);
    expect(fs.readFileSync(destination)).toEqual(body);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ Authorization: "Bearer tok" });
  });

  test("does not send credentials to a cross-origin attachment URL", async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) =>
      new Response("x", { status: 200, headers: { "content-type": "image/png" } })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const attachment = { ...ATTACHMENT, content: "http://evil.test/steal" };
    await createJiraClient(makeConfig()).downloadAttachment(
      attachment,
      path.join(tempDir(), "shot.png")
    );

    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  test("refuses attachments above the configured size limit", async () => {
    global.fetch = jest.fn(async () =>
      new Response("x", {
        status: 200,
        headers: { "content-type": "image/png", "content-length": "999999" },
      })
    ) as unknown as typeof fetch;

    const client = createJiraClient(makeConfig({ JIRAB_MAX_ATTACHMENT_BYTES: "10" }));
    const error = await client
      .downloadAttachment(ATTACHMENT, path.join(tempDir(), "shot.png"))
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraHttpError);
    expect((error as Error).message).toContain("byte limit");
  });

  test("deletes the partial file when the body exceeds the size limit mid-stream", async () => {
    // Content-Length lies (says 5), but the actual body is 20 bytes. The
    // streamToFile byte counter must catch this, delete the partial file,
    // and throw. This covers the exceeded path in streamToFile.
    const body = Buffer.alloc(20, "x");
    global.fetch = jest.fn(async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": "5" },
      })
    ) as unknown as typeof fetch;

    const dir = tempDir();
    const destination = path.join(dir, "shot.png");
    const client = createJiraClient(makeConfig({ JIRAB_MAX_ATTACHMENT_BYTES: "10" }));
    const error = await client
      .downloadAttachment(ATTACHMENT, destination)
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(JiraHttpError);
    expect((error as Error).message).toContain("byte limit");
    // The partial file must have been removed.
    expect(fs.existsSync(destination)).toBe(false);
  });

  test("rejects an EEXIST when the destination exists and force is false", async () => {
    const body = Buffer.from("png-bytes");
    global.fetch = jest.fn(async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.byteLength) },
      })
    ) as unknown as typeof fetch;

    const dir = tempDir();
    const destination = path.join(dir, "shot.png");
    // Pre-create the file so the wx flag fails.
    fs.writeFileSync(destination, "existing");

    const client = createJiraClient(makeConfig());
    const error = await client
      .downloadAttachment(ATTACHMENT, destination, { force: false })
      .catch((err: unknown) => err);

    // Node fs streams emit error objects that carry a `code` but may not be
    // instanceof Error. The EEXIST code must survive through withTimeout and
    // streamToFile so the attachment command can turn it into a UsageError.
    expect((error as NodeJS.ErrnoException).code).toBe("EEXIST");
    // Original file must be untouched.
    expect(fs.readFileSync(destination, "utf8")).toBe("existing");
  });

  test("overwrites an existing file when force is true", async () => {
    const body = Buffer.from("new-bytes");
    global.fetch = jest.fn(async () =>
      new Response(body, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.byteLength) },
      })
    ) as unknown as typeof fetch;

    const dir = tempDir();
    const destination = path.join(dir, "shot.png");
    fs.writeFileSync(destination, "old");

    const client = createJiraClient(makeConfig());
    const result = await client.downloadAttachment(ATTACHMENT, destination, { force: true });

    expect(result.bytes).toBe(body.byteLength);
    expect(fs.readFileSync(destination)).toEqual(body);
  });
});
