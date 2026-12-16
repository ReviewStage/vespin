import {
  UPLOADED_ATTACHMENT_TYPES,
  type UploadedAttachment,
  type UploadedAttachmentType,
} from "@repo/features/agent-wire";
import { SIGNATURE_BYTES } from "@repo/features/image-signature";
import { sniffMediaType } from "@repo/features/media-signature";
import { ACT_KIND } from "@repo/host/acts";
import { sendAct } from "./act.js";

const UPLOADED_TYPES: ReadonlySet<string> = new Set(UPLOADED_ATTACHMENT_TYPES);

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

  const sniffed = head === undefined ? undefined : sniffMediaType(head);

  return isUploadedType(sniffed) ? sniffed : undefined;
}

async function putStraight(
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
