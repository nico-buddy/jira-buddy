import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";

export interface AuditEntry {
  ts: string;
  baseUrl: string;
  command: string;
  target?: string;
  ok: boolean;
  code?: string;
  /** Human-readable failure detail, truncated to keep log lines bounded. */
  reason?: string;
  count?: number;
  durationMs: number;
}

export interface WriteAuditOptions {
  /** Max bytes before rotation (0 = never rotate). */
  maxBytes?: number;
}

/**
 * Append one JSONL record. Auditing must never break a completed command.
 * If the log file exceeds maxBytes, it is rotated to <path>.1 before the
 * new record is written, keeping a single generation of history.
 */
export async function writeAuditLog(
  logPath: string,
  entry: AuditEntry,
  options: WriteAuditOptions = {}
): Promise<string | null> {
  try {
    await mkdir(path.dirname(logPath), { recursive: true });

    const maxBytes = options.maxBytes ?? 0;
    if (maxBytes > 0) {
      await maybeRotate(logPath, maxBytes);
    }

    await appendFile(logPath, `${JSON.stringify(entry)}\n`, "utf8");
    return null;
  } catch (err) {
    return `Failed to write audit log ${logPath}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/**
 * If the log file exists and exceeds maxBytes, rename it to <path>.1.
 *
 * Note: stat → rename is not atomic. Two concurrent jirab processes writing
 * to the same audit file could both stat, both attempt rename, and the second
 * rename fails (caught). Data is not lost — the second process writes to the
 * fresh file the first process recreated. CLI tools rarely contend on a single
 * audit file, so this is acceptable. For a higher-concurrency scenario, use an
 * external log rotator (logrotate) and set audit.maxBytes to 0.
 */
async function maybeRotate(logPath: string, maxBytes: number): Promise<void> {
  let size: number;
  try {
    size = (await stat(logPath)).size;
  } catch {
    return; // file doesn't exist yet, nothing to rotate
  }

  if (size <= maxBytes) return;

  const rotated = `${logPath}.1`;
  try {
    await rename(logPath, rotated);
  } catch {
    // best-effort rotation; leave the old file in place if rename fails
  }
}
