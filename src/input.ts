import fs from "node:fs";
import path from "node:path";

import { ConfigError, UsageError } from "./errors";

/**
 * Resolve text input (JQL) from one of three sources: --file, a positional
 * argument, or stdin. Explicit branching keeps intent readable.
 */
export async function resolveTextInput(
  args: string[],
  file: string | undefined,
  stdin: NodeJS.ReadableStream,
  stdinIsTTY: boolean,
  cwd: string,
  label: string
): Promise<string> {
  let text: string;

  if (file !== undefined) {
    const filePath = path.resolve(cwd, file);
    try {
      text = fs.readFileSync(filePath, "utf8");
    } catch (err) {
      throw new UsageError(
        `Failed to read ${label} file ${filePath}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  } else if (args.length === 0) {
    // No positional argument: read stdin.
    if (stdinIsTTY) {
      throw new UsageError(`Missing ${label}. Pass it as an argument, with --file, or pipe it on stdin.`);
    }
    text = await readStream(stdin);
  } else if (args[0] === "-") {
    // Explicit "-" means stdin.
    text = await readStream(stdin);
  } else {
    // Use the positional argument directly.
    text = args[0];
  }

  text = text.replace(/^\uFEFF/, "").trim();
  if (!text) {
    throw new UsageError(`${label} is empty`);
  }
  return text;
}

export async function readStream(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function loadDotEnv(cwd: string): void {
  const envPath = path.join(cwd, ".env");
  if (!fs.existsSync(envPath)) return;

  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    throw new ConfigError(
      `Failed to load ${envPath}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export function parseFields(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const fields = value.split(",").map((field) => field.trim()).filter(Boolean);
  if (fields.length === 0) {
    throw new UsageError("--fields must be a comma-separated list of field names");
  }
  return fields;
}

export function nonNegativeInteger(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) {
    throw new UsageError(`${flag} must be a non-negative integer`);
  }
  return Number(value);
}
