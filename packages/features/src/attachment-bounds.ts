import { type AgentAttachment, base64Bytes } from "./agent-wire.js";

export const ATTACHMENT_REFUSAL = {
  TOO_LARGE: (name: string) => `${name} is too large to attach.`,
  EMPTY: (name: string) => `${name} is empty.`,
  UNREADABLE: (name: string) => `${name} couldn't be read.`,
  MOVED: (name: string) => `${name} was moved or can't be read.`,
  FULL: (most: number) => `A message can carry up to ${most} files.`,
  TOO_MUCH: "These files are too large to send together.",
} as const;

export interface AttachmentBounds {
  readonly most: number;
  readonly totalBytes: number;
  readonly full: string;
  readonly fileBytes?: ((file: AgentAttachment) => number) | undefined;
}

export interface AttachmentsTaken {
  readonly attachments: readonly AgentAttachment[];
  readonly refusal: string | undefined;
}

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
