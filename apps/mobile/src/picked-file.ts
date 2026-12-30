import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachmentType,
  agentAttachmentTypeOf,
} from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
import { SIGNATURE_BYTES } from "@repo/features/image-signature";
import { sniffMediaType } from "@repo/features/media-signature";

const SIGNATURE_CHARS = (SIGNATURE_BYTES / 3) * 4;

const UNNAMED_VIDEO = "The video";

export interface PickedFile {
  readonly name: string;
  readonly size: number;
  readonly base64: () => Promise<string>;
}

export interface PickedVideo extends Omit<PickedFile, "name"> {
  readonly name: string | undefined;
  readonly mimeType: string | undefined;
}

export interface ReadVideo {
  readonly data: string;
  readonly mediaType: AgentAttachmentType;
  readonly name: string | undefined;
}

export interface RefusedFile {
  readonly refusal: string;
}

export async function readPickedBytes(
  { name, size, base64 }: PickedFile,
  maxBytes: number,
): Promise<{ readonly data: string } | RefusedFile> {
  if (size > maxBytes) return { refusal: ATTACHMENT_REFUSAL.TOO_LARGE(name) };

  if (size <= 0) return { refusal: ATTACHMENT_REFUSAL.UNREADABLE(name) };

  try {
    const data = await base64();

    return data === "" ? { refusal: ATTACHMENT_REFUSAL.UNREADABLE(name) } : { data };
  } catch (cause: unknown) {
    console.error("A picked file was not read.", cause);

    return { refusal: ATTACHMENT_REFUSAL.UNREADABLE(name) };
  }
}

function videoTypeOf(data: string, mimeType: string | undefined): AgentAttachmentType {
  const head = Uint8Array.from(atob(data.slice(0, SIGNATURE_CHARS)), (char) => char.charCodeAt(0));

  return sniffMediaType(head) ?? agentAttachmentTypeOf(mimeType ?? AGENT_ATTACHMENT_TYPE.OTHER);
}

export async function readPickedVideo(
  video: PickedVideo,
  maxBytes: number,
): Promise<ReadVideo | RefusedFile> {
  const read = await readPickedBytes({ ...video, name: video.name ?? UNNAMED_VIDEO }, maxBytes);

  return "refusal" in read
    ? read
    : { data: read.data, mediaType: videoTypeOf(read.data, video.mimeType), name: video.name };
}
