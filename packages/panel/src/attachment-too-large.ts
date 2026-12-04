import {
  PRODUCT_ATTACHMENT_KIND,
  PRODUCT_SURFACE_EVENT,
  type ProductAttachmentKind,
  productAttachmentSize,
} from "@repo/features/analytics";
import { appPlatform } from "./app-platform.js";

export function attachmentKindOf(file: { readonly type: string }): ProductAttachmentKind {
  if (file.type.startsWith("video/")) return PRODUCT_ATTACHMENT_KIND.VIDEO;

  if (file.type.startsWith("audio/")) return PRODUCT_ATTACHMENT_KIND.AUDIO;

  if (file.type.startsWith("text/")) return PRODUCT_ATTACHMENT_KIND.TEXT;

  return PRODUCT_ATTACHMENT_KIND.OTHER;
}

export function countAttachmentTooLarge(kind: ProductAttachmentKind, bytes: number): void {
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.ATTACHMENT_TOO_LARGE, {
    kind,
    size_bucket: productAttachmentSize(bytes),
  });
}
