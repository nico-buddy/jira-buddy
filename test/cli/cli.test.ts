import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";

import { JiraHttpError } from "../../src/errors";
import { runCli, type CliDeps } from "../../src/main";
import { FakeJira, WORKLOGS } from "../helpers/fake-jira";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jirab-cli-"));
  tempDirs.push(dir);
  return dir;
}

function capture(): { stream: NodeJS.WritableStream; text: () => string } {
  let text = "";
  const stream = new Writable({
    write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void) {
      text += chunk.toString();
      callback();
    },
  });
  return { stream, text: () => text };
}

const credentials: NodeJS.ProcessEnv = {
  JIRAB_BASE_URL: "http://jira.test",
  JIRAB_TOKEN: "token",
};

interface RunnerOptions {
  env?: NodeJS.ProcessEnv;
  stdoutIsTTY?: boolean;
  stdinText?: string;
}

function makeRunner(
  dir: string,
  fake: FakeJira,
  options: RunnerOptions = {}
): { deps: CliDeps; out: ReturnType<typeof capture>; err: ReturnType<typeof capture> } {
  const out = capture();
  const err = capture();
  const stdinText = options.stdinText;
  const deps: CliDeps = {
    stdout: out.stream,
    stderr: err.stream,
    stdin: Readable.from(stdinText === undefined ? [] : [stdinText]),
    stdoutIsTTY: options.stdoutIsTTY ?? false,
    stdinIsTTY: stdinText === undefined,
    env: options.env ?? credentials,
    cwd: dir,
    homeDir: dir,
    platform: "linux",
    jiraFactory: () => fake,
  };
  return { deps, out, err };
}

function parseJson(text: string): Record<string, unknown> {
  return JSON.parse(text) as Record<string, unknown>;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("runCli", () => {
  test("prints help without loading config", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { env: {} });
    const code = await runCli(["--help"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("Usage:");
    expect(out.text()).toContain("jirab search");
  });

  test("prints the version", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { env: {} });
    const code = await runCli(["--version"], deps);

    expect(code).toBe(0);
    expect(out.text().trim()).toBe("jirab 0.1.0");
  });

  test("runs a search and emits the JSON envelope", async () => {
    const fake = new FakeJira();
    const { deps, out, err } = makeRunner(tempDir(), fake);

    const code = await runCli(["search", "project = DEMO", "--format", "json"], deps);

    expect(code).toBe(0);
    expect(err.text()).toBe("");
    const envelope = parseJson(out.text());
    expect(envelope).toMatchObject({ ok: true, command: "search", baseUrl: "http://jira.test" });
    expect((envelope.data as { total: number }).total).toBe(2);
    expect(fake.calls).toEqual(["search:project = DEMO:20:0"]);
  });

  test("reads JQL from stdin when the argument is -", async () => {
    const fake = new FakeJira();
    const { deps } = makeRunner(tempDir(), fake, { stdinText: "project = DEMO" });

    const code = await runCli(["search", "-", "--format", "json"], deps);

    expect(code).toBe(0);
    expect(fake.calls[0]).toContain("search:project = DEMO");
  });

  test("rejects a limit above the guard ceiling", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["search", "project = DEMO", "--limit", "500"], deps);

    expect(code).toBe(2);
    expect(parseJson(out.text())).toMatchObject({ ok: false, code: "USAGE" });
  });

  test("shows an issue as aligned detail in a terminal", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["issue", "DEMO-1"], deps);

    expect(code).toBe(0);
    const text = out.text();
    expect(text).toContain("Key");
    expect(text).toContain("DEMO-1");
    expect(text).toContain("Login fails on Safari");
    expect(text).toContain("Description");
    expect(text).toContain("1. open Safari");
  });

  test("includes comments with issue --comments", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["issue", "DEMO-1", "--comments"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("Reproduced on Safari 18.");
    expect(out.text()).toContain("Attached a screenshot.");
  });

  test("supports the get alias", async () => {
    const fake = new FakeJira();
    const { deps } = makeRunner(tempDir(), fake);

    const code = await runCli(["get", "DEMO-1", "--format", "json"], deps);

    expect(code).toBe(0);
    expect(fake.calls[0]).toContain("getIssue:DEMO-1");
  });

  test("renders comments as csv", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["comments", "DEMO-1", "--format", "csv"], deps);

    expect(code).toBe(0);
    expect(out.text().split("\n")[0]).toBe("AUTHOR,CREATED,UPDATED,BODY");
    expect(out.text()).toContain("Alice Chen");
  });

  test("lists worklogs with time spent", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["worklog", "DEMO-1"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("AUTHOR");
    expect(out.text()).toContain("Alice Chen");
    expect(out.text()).toContain("1h 30m");
    expect(out.text()).toContain("分析需求");
  });

  test("warns when worklogs are paginated", async () => {
    const fake = new FakeJira();
    fake.worklogsResponse = {
      startAt: 0,
      maxResults: 2,
      total: 5,
      worklogs: WORKLOGS.worklogs,
    };
    const { deps, out, err } = makeRunner(tempDir(), fake);

    const code = await runCli(["worklog", "DEMO-1", "--limit", "2"], deps);

    expect(code).toBe(0);
    const envelope = parseJson(out.text());
    expect((envelope.data as { total: number }).total).toBe(5);
    expect((envelope.warnings as string[])[0]).toContain("--start 2");
    expect(err.text()).toContain("showing 2 of 5");
  });

  test("lists transitions", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["transitions", "DEMO-1"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("Start Progress");
    expect(out.text()).toContain("Done");
  });

  test("lists attachments with a human readable size", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["attachments", "DEMO-1"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("screenshot.png");
    expect(out.text()).toContain("2.0 KB");
  });

  test("downloads an attachment and refuses to overwrite without --force", async () => {
    const dir = tempDir();
    const { deps, out } = makeRunner(dir, new FakeJira());

    const code = await runCli(["attachment", "9001", "--out", "shot.png", "--format", "json"], deps);
    expect(code).toBe(0);
    const saved = parseJson(out.text()).data as { savedTo: string; bytes: number };
    expect(fs.readFileSync(saved.savedTo, "utf8")).toBe("fake-bytes");
    expect(saved.bytes).toBe(10);

    const secondOut = capture();
    const secondDeps = { ...deps, stdout: secondOut.stream };
    const secondCode = await runCli(["attachment", "9001", "--out", "shot.png"], secondDeps);
    expect(secondCode).toBe(2);
    expect(parseJson(secondOut.text())).toMatchObject({ ok: false, code: "USAGE" });

    const thirdCode = await runCli(
      ["attachment", "9001", "--out", "shot.png", "--force"],
      { ...deps, stdout: capture().stream }
    );
    expect(thirdCode).toBe(0);
  });

  test("only shows columns for the fields requested in a search", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(
      ["search", "project = DEMO", "--fields", "summary,status"],
      deps
    );

    expect(code).toBe(0);
    const header = out.text().split("\n")[0];
    expect(header).toContain("KEY");
    expect(header).toContain("STATUS");
    expect(header).toContain("SUMMARY");
    expect(header).not.toContain("ASSIGNEE");
    expect(header).not.toContain("UPDATED");
  });

  test("limits issue detail rows to the requested fields", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["issue", "DEMO-1", "--fields", "summary"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("Summary");
    expect(out.text()).toContain("Login fails on Safari");
    expect(out.text()).not.toContain("Status");
    expect(out.text()).not.toContain("Unassigned");
  });

  test("reads JQL from --file", async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, "query.jql"), "project = DEMO\n", "utf8");
    const fake = new FakeJira();
    const { deps } = makeRunner(dir, fake);

    const code = await runCli(["search", "--file", "query.jql", "--format", "json"], deps);

    expect(code).toBe(0);
    expect(fake.calls[0]).toContain("search:project = DEMO");
  });

  test("writes into an existing directory passed via --out", async () => {
    const dir = tempDir();
    const downloads = path.join(dir, "downloads");
    fs.mkdirSync(downloads);
    const { deps } = makeRunner(dir, new FakeJira());

    const code = await runCli(
      ["attachment", "9001", "--out", downloads, "--format", "json"],
      deps
    );

    expect(code).toBe(0);
    expect(fs.existsSync(path.join(downloads, "screenshot.png"))).toBe(true);
  });

  test("rejects csv for config", async () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, "jirab.config.json"),
      JSON.stringify({ baseUrl: "http://jira.test", token: "t" }),
      "utf8"
    );
    const { deps, err } = makeRunner(dir, new FakeJira(), { env: {} });

    const code = await runCli(["config", "path", "--format", "csv"], deps);

    expect(code).toBe(2);
    expect(err.text()).toContain("only valid for list commands");
  });

  test("downloads an attachment even when the metadata omits its id", async () => {
    const dir = tempDir();
    const fake = new FakeJira();
    fake.attachmentMeta = { ...fake.attachmentMeta, id: undefined };
    const { deps, out } = makeRunner(dir, fake, { stdoutIsTTY: true });

    const code = await runCli(["attachment", "9001", "--out", "shot.png"], deps);

    expect(code).toBe(0);
    expect(out.text()).toContain("Attachment  9001");
    expect(fs.existsSync(path.join(dir, "shot.png"))).toBe(true);
  });

  test("shows the current user", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["me", "--format", "json"], deps);

    expect(code).toBe(0);
    expect((parseJson(out.text()).data as { user: { name: string } }).user.name).toBe("alice");
  });

  test("doctor reports a healthy read-only connection", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["doctor", "--format", "json"], deps);

    expect(code).toBe(0);
    const data = parseJson(out.text()).data as { healthy: boolean; auth: string };
    expect(data.healthy).toBe(true);
    expect(data.auth).toBe("token");
  });

  test("renders doctor checks as a table", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

    const code = await runCli(["doctor"], deps);

    expect(code).toBe(0);
    const lines = out.text().split("\n");
    expect(lines[0]).toContain("CHECK");
    expect(out.text()).toContain("server");
    expect(out.text()).toContain("identity");
    expect(out.text()).toContain("Alice Chen (alice)");
  });

  test("doctor fails when the server is unreachable", async () => {
    const fake = new FakeJira();
    fake.failWith = new JiraHttpError(401, "Unauthorized", "GET", "/rest/api/2/serverInfo", "auth failed");
    const { deps, out } = makeRunner(tempDir(), fake);

    const code = await runCli(["doctor"], deps);

    expect(code).toBe(1);
    const data = parseJson(out.text()).data as { healthy: boolean };
    expect(data.healthy).toBe(false);
  });

  test("rejects csv for detail commands", async () => {
    const { deps, out, err } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["issue", "DEMO-1", "--format", "csv"], deps);

    expect(code).toBe(2);
    expect(out.text()).toBe("");
    expect(err.text()).toContain("only valid for list commands");
  });

  test("rejects unknown commands", async () => {
    const { deps, out } = makeRunner(tempDir(), new FakeJira());

    const code = await runCli(["frobnicate"], deps);

    expect(code).toBe(2);
    expect(parseJson(out.text())).toMatchObject({ ok: false, code: "USAGE" });
  });

  test("prints the config path", async () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, "jirab.config.json"),
      JSON.stringify({ baseUrl: "http://jira.test", token: "t" }),
      "utf8"
    );
    const { deps, out } = makeRunner(dir, new FakeJira(), { env: {} });

    const code = await runCli(["config", "path", "--format", "table"], deps);

    expect(code).toBe(0);
    expect(out.text().trim()).toBe(path.join(dir, "jirab.config.json"));
  });

  test("writes a JSONL audit record", async () => {
    const dir = tempDir();
    const auditPath = path.join(dir, "logs", "audit.jsonl");
    const { deps } = makeRunner(dir, new FakeJira());

    const code = await runCli(
      ["search", "project = DEMO", "--format", "json", "--audit-log", auditPath],
      deps
    );

    expect(code).toBe(0);
    const lines = fs.readFileSync(auditPath, "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      command: "search",
      target: "project = DEMO",
      ok: true,
      count: 2,
    });
  });

  describe("completion", () => {
    test("prints a bash completion script", async () => {
      const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

      const code = await runCli(["completion", "bash"], deps);

      expect(code).toBe(0);
      expect(out.text()).toContain("_jirab");
      expect(out.text()).toContain("complete -F _jirab jirab");
    });

    test("prints a zsh completion script", async () => {
      const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

      const code = await runCli(["completion", "zsh"], deps);

      expect(code).toBe(0);
      expect(out.text()).toContain("#compdef jirab");
    });

    test("prints a fish completion script", async () => {
      const { deps, out } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

      const code = await runCli(["completion", "fish"], deps);

      expect(code).toBe(0);
      expect(out.text()).toContain("complete -c jirab");
    });

    test("rejects an unsupported shell", async () => {
      const { deps, out } = makeRunner(tempDir(), new FakeJira());

      const code = await runCli(["completion", "powershell"], deps);

      expect(code).toBe(2);
      expect(parseJson(out.text())).toMatchObject({ ok: false, code: "USAGE" });
    });

    test("rejects a missing shell argument", async () => {
      const { deps, err } = makeRunner(tempDir(), new FakeJira(), { stdoutIsTTY: true });

      const code = await runCli(["completion"], deps);

      expect(code).toBe(2);
      expect(err.text()).toContain("Usage: jirab completion");
    });

    test("emits json envelope with --format json", async () => {
      const { deps, out } = makeRunner(tempDir(), new FakeJira());

      const code = await runCli(["completion", "bash", "--format", "json"], deps);

      expect(code).toBe(0);
      const parsed = parseJson(out.text());
      expect(parsed).toMatchObject({ ok: true, command: "completion" });
    });
  });
});
