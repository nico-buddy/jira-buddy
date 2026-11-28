import fs from "node:fs";
import path from "node:path";

import { UsageError } from "../errors";
import { formatBytes, userName } from "../jira/shape";
import type { CommandContext, CommandResult } from "./types";

export interface AttachmentOptions {
  attachmentId: string;
  out?: string;
  force: boolean;
  cwd: string;
}

export async function runAttachmentCommand(
  ctx: CommandContext,
  options: AttachmentOptions
): Promise<CommandResult> {
  const attachment = await ctx.jira.attachment(options.attachmentId);
  const attachmentLabel = attachment.id ?? options.attachmentId;

  const fileName = safeFileName(attachment.filename, attachmentLabel);
  const destination = resolveDestination(options, fileName);

  // No existsSync pre-check here: the write stream uses flag "wx" when
  // force=false, which atomically rejects an existing file and closes the
  // TOCTOU window a separate check would leave open.
  let downloaded;
  try {
    downloaded = await ctx.jira.downloadAttachment(attachment, destination, { force: options.force });
  } catch (err) {
    if (isEexistError(err) && !options.force) {
      throw new UsageError(`File already exists: ${destination} (pass --force to overwrite)`);
    }
    throw err;
  }

  return {
    data: {
      attachment,
      savedTo: downloaded.path,
      bytes: downloaded.bytes,
      mimeType: downloaded.mimeType,
    },
    detail: [
      { label: "Attachment", value: attachmentLabel },
      { label: "Filename", value: attachment.filename ?? "" },
      { label: "MIME type", value: downloaded.mimeType },
      { label: "Size", value: `${formatBytes(downloaded.bytes)} (${downloaded.bytes} bytes)` },
      { label: "Created", value: attachment.created ?? "" },
      { label: "Author", value: userName(attachment.author, "") },
      { label: "Saved to", value: downloaded.path },
    ],
    warnings: downloaded.bytes === 0 ? ["downloaded file is empty"] : undefined,
  };
}

function resolveDestination(options: AttachmentOptions, fileName: string): string {
  if (!options.out) return path.resolve(options.cwd, fileName);

  const resolved = path.resolve(options.cwd, options.out);
  // Directory detection here has a benign TOCTOU window: between existsSync
  // and statSync the path could change. This only affects whether we treat
  // --out as a directory or a filename, not a security-critical path. The
  // actual file write is protected atomically by the 'wx' flag in streamToFile.
  const looksLikeDirectory =
    /[\\/]$/.test(options.out) || (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory());

  return looksLikeDirectory ? path.join(resolved, fileName) : resolved;
}

function safeFileName(fileName: string | undefined, attachmentId: string): string {
  const base = path
    .basename(fileName ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/, "")
    .trim();
  return base && base !== "." && base !== ".." ? base : `attachment-${attachmentId}`;
}

function isEexistError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (err as NodeJS.ErrnoException).code === "EEXIST";
}
