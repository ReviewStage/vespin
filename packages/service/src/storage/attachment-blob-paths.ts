import { isWireUuid } from "@repo/features";

const ATTACHMENTS_FOLDER = "attachments";

export const ATTACHMENT_BLOB_VARIANT = {
  ORIGINAL: "original",
  PHONE: "phone",
} as const;

export type AttachmentBlobVariant =
  (typeof ATTACHMENT_BLOB_VARIANT)[keyof typeof ATTACHMENT_BLOB_VARIANT];

const VARIANT_SEGMENT = {
  [ATTACHMENT_BLOB_VARIANT.ORIGINAL]: undefined,
  [ATTACHMENT_BLOB_VARIANT.PHONE]: "phone",
} as const satisfies Record<AttachmentBlobVariant, string | undefined>;

export function attachmentBlobPath(
  attachmentId: string,
  variant: AttachmentBlobVariant = ATTACHMENT_BLOB_VARIANT.ORIGINAL,
): string {
  if (!isWireUuid(attachmentId)) {
    throw new Error("attachmentBlobPath: an attachment id must be a lowercase UUID.");
  }

  const segment = VARIANT_SEGMENT[variant];

  return segment === undefined
    ? [ATTACHMENTS_FOLDER, attachmentId].join("/")
    : [ATTACHMENTS_FOLDER, attachmentId, segment].join("/");
}
