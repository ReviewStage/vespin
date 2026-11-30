/**
 * attachment-bounds.ts -- which files a message's box takes on top of those it holds, under its count, each file's own bound, and its bytes together, and the words a file left out is said in, the panel's and the iOS app's alike.
 *
 * A file past a bound is left out and the rest are still taken: one too
 * large alone, or one that would pass the bytes a message carries together,
 * is skipped, and a later file that fits comes; only the count stops the
 * take, since every file after it would pass it too. The first file left
 * out is the one said.
 */

import { type AgentAttachment, base64Bytes } from "./agent-wire.js";

/** Why a file did not come, in the words a box's note says. */
export const ATTACHMENT_REFUSAL = {
  TOO_LARGE: (name: string) => `${name} is too large to attach.`,
  EMPTY: (name: string) => `${name} is empty.`,
  UNREADABLE: (name: string) => `${name} couldn't be read.`,
  FULL: (most: number) => `A message can carry up to ${most} files.`,
  TOO_MUCH: "These files are too large to send together.",
} as const;

/** A box's bounds: how many files it carries, their bytes together, what it says once full, and, where it holds each file to a bound of its own as it takes it, that bound for a file. */
export interface AttachmentBounds {
  readonly most: number;
  readonly totalBytes: number;
  readonly full: string;
  readonly fileBytes?: ((file: AgentAttachment) => number) | undefined;
}

/** The files a box holds once it took what it could, in order, and why the first file it left out did not come; none where every one came. */
export interface AttachmentsTaken {
  readonly attachments: readonly AgentAttachment[];
  readonly refusal: string | undefined;
}

/** `adding` taken after `held`, in order, each while the box stays within `bounds`, a file past one left out and the rest still taken. */
export function takeWithinBounds(
  held: readonly AgentAttachment[],
  adding: readonly AgentAttachment[],
  bounds: AttachmentBounds,
): AttachmentsTaken {
  const attachments = [...held];
  let total = held.reduce((sum, each) => sum + base64Bytes(each.data), 0);
  let refusal: string | undefined;

  for (const file of adding) {
    if (attachments.length >= bounds.most) {
      refusal ??= bounds.full;
      break;
    }

    const bytes = base64Bytes(file.data);

    if (bounds.fileBytes !== undefined && bytes > bounds.fileBytes(file)) {
      refusal ??= ATTACHMENT_REFUSAL.TOO_LARGE(file.name);
      continue;
    }

    if (total + bytes > bounds.totalBytes) {
      refusal ??= ATTACHMENT_REFUSAL.TOO_MUCH;
      continue;
    }

    attachments.push(file);
    total += bytes;
  }

  return { attachments, refusal };
}
