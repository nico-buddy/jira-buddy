import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { writeAuditLog, type AuditEntry } from "../src/audit";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jirab-audit-"));
  tempDirs.push(dir);
  return dir;
}

const entry: AuditEntry = {
  ts: "2026-11-04T18:00:00.000Z",
  baseUrl: "http://jira.test",
  command: "search",
  target: "project = DEMO",
  ok: true,
  count: 2,
  durationMs: 42,
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("writeAuditLog", () => {
  test("appends a JSONL record and returns null", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "audit.jsonl");

    const warning = await writeAuditLog(logPath, entry);

    expect(warning).toBeNull();
    const lines = fs.readFileSync(logPath, "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ command: "search", ok: true });
  });

  test("creates the parent directory if it does not exist", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "nested", "deep", "audit.jsonl");

    await writeAuditLog(logPath, entry);

    expect(fs.existsSync(logPath)).toBe(true);
  });

  test("does not rotate when maxBytes is 0", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "audit.jsonl");
    // Pre-write a large file.
    fs.writeFileSync(logPath, "x".repeat(1000));

    await writeAuditLog(logPath, entry, { maxBytes: 0 });

    // No .1 file should exist.
    expect(fs.existsSync(`${logPath}.1`)).toBe(false);
    // The original large content is still there, followed by our record.
    const content = fs.readFileSync(logPath, "utf8");
    expect(content.startsWith("x".repeat(1000))).toBe(true);
  });

  test("rotates to .1 when the file exceeds maxBytes", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "audit.jsonl");
    const oldContent = "old-line\n".repeat(200); // ~1600 bytes
    fs.writeFileSync(logPath, oldContent);

    await writeAuditLog(logPath, entry, { maxBytes: 100 });

    // The old content moved to .1.
    expect(fs.existsSync(`${logPath}.1`)).toBe(true);
    expect(fs.readFileSync(`${logPath}.1`, "utf8")).toBe(oldContent);
    // The new log file contains only the new record.
    const fresh = fs.readFileSync(logPath, "utf8").trim();
    expect(JSON.parse(fresh)).toMatchObject({ command: "search" });
  });

  test("does not rotate when the file is under maxBytes", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "audit.jsonl");
    fs.writeFileSync(logPath, "small\n");

    await writeAuditLog(logPath, entry, { maxBytes: 10000 });

    expect(fs.existsSync(`${logPath}.1`)).toBe(false);
    const content = fs.readFileSync(logPath, "utf8");
    expect(content.startsWith("small\n")).toBe(true);
  });

  test("does not rotate when the file does not exist yet", async () => {
    const dir = tempDir();
    const logPath = path.join(dir, "audit.jsonl");

    await writeAuditLog(logPath, entry, { maxBytes: 10 });

    expect(fs.existsSync(`${logPath}.1`)).toBe(false);
    expect(fs.existsSync(logPath)).toBe(true);
  });

  test("returns a warning string instead of throwing on write failure", async () => {
    // Pointing at a path whose parent is a file makes mkdir fail.
    const dir = tempDir();
    const blocker = path.join(dir, "blocker");
    fs.writeFileSync(blocker, "x");
    const logPath = path.join(blocker, "audit.jsonl");

    const warning = await writeAuditLog(logPath, entry);

    expect(warning).not.toBeNull();
    expect(warning).toContain("Failed to write audit log");
  });
});
