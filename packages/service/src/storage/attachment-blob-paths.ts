import { isWireUuid } from "@repo/features";

export function attachmentBlobPath(attachmentId: string): string {
  if (!isWireUuid(attachmentId)) {
    throw new Error("attachmentBlobPath: an attachment id must be a lowercase UUID.");
  }

  return `attachments/${attachmentId}`;
}

export function soundBlobPath(soundId: string): string {
  return `sounds/${soundId}`;
}
