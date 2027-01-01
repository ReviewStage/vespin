import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachmentType,
  agentAttachmentTypeOf,
} from "@repo/features/agent-wire";
import {
  ATTACHMENT_REFUSAL,
  ATTACHMENT_REFUSAL_REASON,
  type AttachmentRefused,
} from "@repo/features/attachment-bounds";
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

export function unreadableFile(name: string): AttachmentRefused {
  return {
    refusal: ATTACHMENT_REFUSAL.UNREADABLE(name),
    reason: ATTACHMENT_REFUSAL_REASON.UNREADABLE,
  };
}

export async function readPickedBytes(
  { name, size, base64 }: PickedFile,
  maxBytes: number,
): Promise<{ readonly data: string } | AttachmentRefused> {
  if (size > maxBytes) {
    return {
      refusal: ATTACHMENT_REFUSAL.TOO_LARGE(name),
      reason: ATTACHMENT_REFUSAL_REASON.TOO_LARGE,
    };
  }

  if (size <= 0) return unreadableFile(name);

  try {
    const data = await base64();

    return data === "" ? unreadableFile(name) : { data };
  } catch (cause: unknown) {
    console.error("A picked file was not read.", cause);

    return unreadableFile(name);
  }
}

function videoTypeOf(data: string, mimeType: string | undefined): AgentAttachmentType {
  const head = Uint8Array.from(atob(data.slice(0, SIGNATURE_CHARS)), (char) => char.charCodeAt(0));

  return sniffMediaType(head) ?? agentAttachmentTypeOf(mimeType ?? AGENT_ATTACHMENT_TYPE.OTHER);
}

export async function readPickedVideo(
  video: PickedVideo,
  maxBytes: number,
): Promise<ReadVideo | AttachmentRefused> {
  const read = await readPickedBytes({ ...video, name: video.name ?? UNNAMED_VIDEO }, maxBytes);

  return "refusal" in read
    ? read
    : { data: read.data, mediaType: videoTypeOf(read.data, video.mimeType), name: video.name };
}
