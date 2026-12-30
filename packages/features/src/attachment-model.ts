import { AGENT_ATTACHMENT_TYPE, base64Bytes } from "./agent-wire.js";
import { isAudioType } from "./conversation-picture-wire.js";
import { formatBytes } from "./number-format.js";
import type { RecordingMark } from "./recording-wire.js";
import { countWords } from "./words.js";

const PEEK_CHARS = 1_000;

export interface RecordingComparison {
  readonly beforeUrl: string;
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
  readonly beforeMarks?: readonly RecordingMark[] | undefined;
}

export interface FileChip {
  readonly name: string;
  readonly mediaType: string;
  readonly url: string;
  readonly mediaId?: string | undefined;
  readonly alt?: string | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparison | undefined;
}

export const ATTACHMENT_VIEW = {
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  PDF: "pdf",
  DIAGRAM: "diagram",
  TEXT: "text",
  OTHER: "other",
} as const;

export type AttachmentView = (typeof ATTACHMENT_VIEW)[keyof typeof ATTACHMENT_VIEW];

const PLAYED_VIDEO_TYPE = { WEBM: "video/webm", MP4: "video/mp4" } as const;
const PLAYED_VIDEO_TYPES: ReadonlySet<string> = new Set(Object.values(PLAYED_VIDEO_TYPE));

const DATA_URL_TYPE = /^data:([^;,]+)/u;
const UNKNOWN_TYPE = "application/octet-stream";

const UNNAMED_PICTURE = "Picture";
const UNSAFE_IN_FILE_NAME = /[/\\:]/gu;

const DIAGRAM_EXTENSION = /\.(?:mmd|mermaid)$/iu;

export function chipBase64(file: FileChip): string {
  return file.url.startsWith("data:") ? file.url.slice(file.url.indexOf(",") + 1) : "";
}

export function dataUrlMediaType(url: string): string {
  return DATA_URL_TYPE.exec(url)?.[1] ?? UNKNOWN_TYPE;
}

export function sanitizeFileName(name: string): string {
  return name.replaceAll(UNSAFE_IN_FILE_NAME, "-");
}

export function pictureFileName(label: string, mediaType: string): string {
  const words = label.trim() || UNNAMED_PICTURE;
  const extension = mediaType.slice(mediaType.indexOf("/") + 1).replace(/\+.*$/u, "");

  return `${sanitizeFileName(words)}.${extension}`;
}

export const UPLOADING_WORDS = "Uploading";

export function sizeLabel(base64: string): string {
  return formatBytes(base64Bytes(base64));
}

export function attachmentView(file: FileChip): AttachmentView {
  if (file.mediaType.startsWith("image/")) return ATTACHMENT_VIEW.IMAGE;

  if (PLAYED_VIDEO_TYPES.has(file.mediaType)) return ATTACHMENT_VIEW.VIDEO;

  if (isAudioType(file.mediaType)) return ATTACHMENT_VIEW.AUDIO;

  if (file.mediaType === AGENT_ATTACHMENT_TYPE.PDF) return ATTACHMENT_VIEW.PDF;

  if (!file.mediaType.startsWith("text/")) return ATTACHMENT_VIEW.OTHER;

  return DIAGRAM_EXTENSION.test(file.name) ? ATTACHMENT_VIEW.DIAGRAM : ATTACHMENT_VIEW.TEXT;
}

export function attachmentText(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

  return new TextDecoder().decode(bytes);
}

export function linesLabel(text: string): string {
  const breaks = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

  return countWords(Math.max(1, breaks), { one: "line", many: "lines" });
}

export function chipSize(file: FileChip, base64: string): string {
  if (attachmentView(file) !== ATTACHMENT_VIEW.TEXT) return sizeLabel(base64);

  try {
    return linesLabel(attachmentText(base64));
  } catch {
    return sizeLabel(base64);
  }
}

export function peekOf(text: string): string {
  return text.slice(0, PEEK_CHARS);
}
