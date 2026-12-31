import {
  UPLOADED_ATTACHMENT_TYPES,
  type UploadedAttachment,
  type UploadedAttachmentType,
} from "@repo/features/agent-wire";
import { PICTURE_TYPE, SIGNATURE_BYTES, sniffPictureType } from "@repo/features/image-signature";
import { sniffMediaType } from "@repo/features/media-signature";
import { ACT_KIND } from "@repo/host/acts";
import { sendAct } from "./act.js";

const UPLOADED_TYPES: ReadonlySet<string> = new Set(UPLOADED_ATTACHMENT_TYPES);

const MAX_UPLOAD_PREVIEWS = 64;

const uploadPreviews = new Map<string, string>();

export function keepUploadPreview(upload: string, url: string): void {
  if (url === "") return;
  uploadPreviews.delete(upload);
  uploadPreviews.set(upload, url);

  if (uploadPreviews.size > MAX_UPLOAD_PREVIEWS) {
    const oldest = uploadPreviews.keys().next().value;

    if (oldest !== undefined) uploadPreviews.delete(oldest);
  }
}

export function uploadPreviewUrl(file: UploadedAttachment): string {
  return uploadPreviews.get(file.upload) ?? "";
}

export function forgetUploadPreviews(): void {
  uploadPreviews.clear();
}

function isUploadedType(type: string | undefined): type is UploadedAttachmentType {
  return type !== undefined && UPLOADED_TYPES.has(type);
}

export async function uploadedTypeOf(file: File): Promise<UploadedAttachmentType | undefined> {
  const head = await file
    .slice(0, SIGNATURE_BYTES)
    .arrayBuffer()
    .then(
      (buffer) => new Uint8Array(buffer),
      () => undefined,
    );

  if (head === undefined) return undefined;
  const sniffed = sniffMediaType(head);

  if (isUploadedType(sniffed)) return sniffed;
  const picture = sniffPictureType(head);

  return picture === PICTURE_TYPE.GIF && isUploadedType(picture) ? picture : undefined;
}

export async function putStraight(
  url: string,
  headers: Readonly<Record<string, string>>,
  file: File,
): Promise<boolean> {
  return fetch(url, { method: "PUT", headers, body: file }).then(
    (answer) => answer.ok,
    () => false,
  );
}

export async function uploadedAttachment(
  file: File,
  name: string,
  mediaType: UploadedAttachmentType,
): Promise<UploadedAttachment | undefined> {
  const byteCount = file.size;

  const presigned = await sendAct(ACT_KIND.AGENTS_ATTACHMENT_UPLOAD, {
    mediaType,
    byteCount,
  }).catch(() => undefined);

  if (presigned === undefined || "failure" in presigned) return undefined;
  const landed = await putStraight(presigned.url, presigned.headers, file);

  return landed ? { name, mediaType, upload: presigned.upload, byteCount } : undefined;
}
