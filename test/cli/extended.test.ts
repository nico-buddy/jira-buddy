import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";

import { parsePermissions, assertPermission } from "../../src/permissions";
import { runCli, type CliDeps } from "../../src/main";
import { FakeJira } from "../helpers/fake-jira";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jirab-ext-"));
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

interface RunOpts {
  /** Raw contents of jirab.config.json (without credentials — those come from env). */
  configFile?: string;
}

async function run(args: string[], opts: RunOpts = {}): Promise<{
  code: number;
  out: Record<string, unknown>;
  err: string;
  fake: FakeJira;
}> {
  const dir = tempDir();
  if (opts.configFile) {
    fs.writeFileSync(path.join(dir, "jirab.config.json"), opts.configFile, "utf8");
  }
  const out = capture();
  const err = capture();
  const fake = new FakeJira();
  const deps: CliDeps = {
    stdout: out.stream,
    stderr: err.stream,
    stdin: Readable.from([]),
    stdoutIsTTY: false,
    stdinIsTTY: true,
    env: { JIRAB_BASE_URL: "http://jira.test", JIRAB_TOKEN: "token" },
    cwd: dir,
    homeDir: dir,
    platform: "linux",
    jiraFactory: () => fake,
  };
  const code = await runCli(args, deps);
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(out.text()) as Record<string, unknown>; } catch { /* non-json */ }
  return { code, out: parsed, err: err.text(), fake };
}

const RW_CONFIG = JSON.stringify({ permissions: { mode: "readwrite" } });
const RW_ALLOW = JSON.stringify({ permissions: { mode: "readwrite", allow: ["issue.comment"] } });

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("permissions model", () => {
  test("defaults to readonly with no config", () => {
    const p = parsePermissions(undefined);
    expect(p.mode).toBe("readonly");
    expect(p.configured).toBe(false);
  });

  test("rejects invalid mode", () => {
    expect(() => parsePermissions({ mode: "admin" })).toThrow(/readwrite/);
  });

  test("read operations always allowed", () => {
    const p = parsePermissions(undefined);
    expect(() => assertPermission(p, "search")).not.toThrow();
    expect(() => assertPermission(p, "changelog")).not.toThrow();
  });

  test("write blocked in readonly mode", () => {
    const p = parsePermissions(undefined);
    expect(() => assertPermission(p, "create")).toThrow(/readwrite/);
  });

  test("allow list gates specific writes", () => {
    const p = parsePermissions(RW_ALLOW ? JSON.parse(RW_ALLOW).permissions : undefined);
    expect(() => assertPermission(p, "comment")).not.toThrow();
    expect(() => assertPermission(p, "create")).toThrow(/not in permissions.allow/);
  });

  test("deny overrides allow with wildcard", () => {
    const p = parsePermissions({ mode: "readwrite", allow: ["issue.*"], deny: ["issue.comment"] });
    expect(() => assertPermission(p, "assign")).not.toThrow();
    expect(() => assertPermission(p, "comment")).toThrow(/deny/);
  });
});

describe("read enhancements", () => {
  test("changelog lists history", async () => {
    const r = await run(["changelog", "DEMO-1"]);
    expect(r.code).toBe(0);
    const data = r.out.data as { histories: unknown[] };
    expect(data.histories).toHaveLength(1);
    expect(r.fake.calls[0]).toMatch(/^changelog:/);
  });

  test("filters lists favourite filters", async () => {
    const r = await run(["filters"]);
    expect(r.code).toBe(0);
    expect((r.out.data as { filters: unknown[] }).filters).toHaveLength(1);
  });

  test("projects lists projects", async () => {
    const r = await run(["projects"]);
    expect(r.code).toBe(0);
    expect((r.out.data as { projects: unknown[] }).projects).toHaveLength(1);
  });

  test("users searches by query", async () => {
    const r = await run(["users", "alice"]);
    expect(r.code).toBe(0);
    expect(r.fake.calls[0]).toBe("users:alice:20");
  });

  test("versions lists project versions", async () => {
    const r = await run(["versions", "DEMO"]);
    expect(r.code).toBe(0);
    expect(r.fake.calls[0]).toBe("versions:DEMO");
  });
});

describe("write commands", () => {
  test("write blocked in default readonly, exit 5, no HTTP call", async () => {
    const r = await run(["comment", "DEMO-1", "--body", "hello", "--yes"]);
    expect(r.code).toBe(5);
    expect(r.out).toMatchObject({ ok: false, code: "PERMISSION" });
    expect(r.fake.calls).toHaveLength(0);
  });

  test("create dry-run by default, no HTTP call", async () => {
    const r = await run(["create", "--project", "DEMO", "--summary", "Bug"], { configFile: RW_CONFIG });
    expect(r.code).toBe(0);
    const data = r.out.data as { dryRun: boolean; request: { body: { fields: Record<string, unknown> } } };
    expect(data.dryRun).toBe(true);
    expect(data.request.body.fields.summary).toBe("Bug");
    expect(r.fake.calls).toHaveLength(0);
  });

  test("create with --yes submits", async () => {
    const r = await run(["create", "--project", "DEMO", "--summary", "Bug", "--yes"], { configFile: RW_CONFIG });
    expect(r.code).toBe(0);
    expect((r.out.data as { dryRun: boolean }).dryRun).toBe(false);
    expect(r.fake.calls.some((c) => c.startsWith("create:"))).toBe(true);
  });

  test("transition dry-run then submit", async () => {
    const dry = await run(["transition", "DEMO-1", "--to", "31"], { configFile: RW_CONFIG });
    expect((dry.out.data as { dryRun: boolean }).dryRun).toBe(true);
    expect(dry.fake.calls).toHaveLength(0);

    const yes = await run(["transition", "DEMO-1", "--to", "31", "--yes"], { configFile: RW_CONFIG });
    expect(yes.code).toBe(0);
    expect(yes.fake.calls[0]).toMatch(/^transition:DEMO-1:31:/);
  });

  test("comment with --yes submits body", async () => {
    const r = await run(["comment", "DEMO-1", "--body", "Fixed", "--yes"], { configFile: RW_ALLOW });
    expect(r.code).toBe(0);
    expect(r.fake.calls[0]).toBe("addComment:DEMO-1:Fixed");
  });

  test("allow list blocks unlisted write", async () => {
    const r = await run(["assign", "DEMO-1", "--to", "alice", "--yes"], { configFile: RW_ALLOW });
    expect(r.code).toBe(5);
    expect(r.fake.calls).toHaveLength(0);
  });

  test("assign none unassigns", async () => {
    const r = await run(["assign", "DEMO-1", "--to", "none", "--yes"], { configFile: RW_CONFIG });
    expect(r.code).toBe(0);
    expect(r.fake.calls[0]).toBe("assign:DEMO-1:none");
  });

  test("worklog-add dry-run shows timeSpent", async () => {
    const r = await run(["worklog-add", "DEMO-1", "--time", "2h"], { configFile: RW_CONFIG });
    expect(r.code).toBe(0);
    const data = r.out.data as { request: { body: { timeSpent: string } } };
    expect(data.request.body.timeSpent).toBe("2h");
    expect(r.fake.calls).toHaveLength(0);
  });

  test("missing required flag is usage error", async () => {
    const r = await run(["create", "--project", "DEMO"], { configFile: RW_CONFIG });
    expect(r.code).toBe(2);
    expect(r.out).toMatchObject({ code: "USAGE" });
  });

  test("doctor reports permissions mode", async () => {
    const r = await run(["doctor"], { configFile: RW_CONFIG });
    expect(r.code).toBe(0);
    const data = r.out.data as { checks: Array<{ check: string; detail: string }> };
    const mode = data.checks.find((c) => c.check === "mode");
    expect(mode?.detail).toContain("readwrite");
  });
});

describe("completion", () => {
  test("includes new read/write commands", async () => {
    const r = await run(["completion", "bash"]);
    expect(r.code).toBe(0);
    const data = r.out.data as { shell: string };
    expect(data.shell).toBe("bash");
    // completion script is emitted via detail; capture it directly from source
    const { runCompletionCommand } = await import("../../src/commands/completion");
    const script = runCompletionCommand("bash").detail![0].value;
    for (const cmd of ["changelog", "filters", "projects", "users", "versions", "create", "transition", "comment", "assign", "worklog-add"]) {
      expect(script).toContain(cmd);
    }
  });
});
