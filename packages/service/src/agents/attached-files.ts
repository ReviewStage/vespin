import type { DatabaseServices } from "@repo/database/core/query";
import {
  dataUrl,
  fileMark,
  type HandedFile,
  inlinedFile,
  isMentionedText,
  type KeptImage,
  keptImageLine,
  keptImageMetadata,
  keptImageOfLine,
  textOf,
} from "@repo/database/models/attached-file-parts";
import { COALESCED_LINE_SEPARATOR } from "@repo/database/models/message-reads";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachment,
  isInlinedText,
} from "@repo/features/agent-wire";
import { placedFiles } from "@repo/features/file-marker";
import { MENTION_KIND, memberMentionOf } from "@repo/features/mention-link";
import type { FileUIPart, UserContent } from "ai";
import { Effect } from "effect";
import { keepPictureNote } from "../storage/attachment-keeps.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";

const INLINED_FILE = /^Attached file: ([^\n]+)\n(`{3,})\n([\s\S]*)\n\2$/u;

const WRITTEN_HEAD_LINES = 40;

const WRITTEN_HEAD_BYTES = 4_000;

const WRITTEN_PATH_BYTES = 512;

type ContentPart = Exclude<UserContent, string>[number];

const KEPT_IMAGE_TYPES: ReadonlySet<string> = new Set([
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
]);

const IMAGE_TYPES: ReadonlySet<string> = new Set([...KEPT_IMAGE_TYPES, AGENT_ATTACHMENT_TYPE.GIF]);

function keptImage(
  target: ConversationTarget,
  file: AgentAttachment,
): Effect.Effect<KeptImage, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.map(
    keepPictureNote(target, new Uint8Array(Buffer.from(file.data, "base64"))),
    (note): KeptImage => ("picture" in note ? { id: note.picture.id } : { omitted: note.omitted }),
  );
}

export function keptHandedImages(
  target: ConversationTarget,
  files: readonly AgentAttachment[],
): Effect.Effect<readonly HandedFile[], TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.forEach(files, (file) =>
    KEPT_IMAGE_TYPES.has(file.mediaType)
      ? Effect.map(keptImage(target, file), (kept): HandedFile => ({ ...file, kept }))
      : Effect.succeed<HandedFile>(file),
  );
}

const SENDER_LABEL_LEAD = "[sender: ";

const SENDER_LABEL_TAIL = ", a teammate]";

export function senderLabel(teammate: string): string {
  return `${SENDER_LABEL_LEAD}${teammate}${SENDER_LABEL_TAIL}`;
}

function isSenderLabel(text: string): boolean {
  if (!text.startsWith(SENDER_LABEL_LEAD) || !text.endsWith(SENDER_LABEL_TAIL)) return false;
  const link = text.slice(SENDER_LABEL_LEAD.length, -SENDER_LABEL_TAIL.length);

  return link.startsWith("[@") && memberMentionOf(link)?.kind === MENTION_KIND.PERSON;
}

function handedFileParts(file: HandedFile): ContentPart[] {
  return [
    {
      type: "file" as const,
      data: dataUrl(file.mediaType, file.data),
      mediaType: file.mediaType,
      filename: file.name,
    },
    ...(file.kept === undefined
      ? []
      : [{ type: "text" as const, text: keptImageLine(file.name, file.kept) }]),
  ];
}

function attachedFileParts(file: HandedFile): ContentPart[] {
  return isInlinedText(file)
    ? [{ type: "text" as const, text: inlinedFile(file.name, textOf(file.data)) }]
    : handedFileParts(file);
}

function lineCount(text: string): number {
  return text.replace(/\n$/u, "").split("\n").length;
}

function headOf(text: string): string {
  const lines = text.split("\n").slice(0, WRITTEN_HEAD_LINES).join("\n");
  let head = "";
  let bytes = 0;

  for (const char of lines) {
    bytes += Buffer.byteLength(char);

    if (bytes > WRITTEN_HEAD_BYTES) break;
    head += char;
  }

  return head;
}

function sizeWords(bytes: Uint8Array): string {
  return `${bytes.byteLength.toLocaleString("en-US")} bytes`;
}

export function writtenFileLine(
  name: string,
  mediaType: string,
  path: string,
  bytes: Uint8Array,
): string {
  return `[${name} (${mediaType}, ${sizeWords(bytes)}) was attached: it is at ${path}, read it from there with your own tools]`;
}

export function writtenTextLine(name: string, path: string, bytes: Uint8Array): string {
  const text = Buffer.from(bytes).toString("utf8");
  const head = headOf(text);
  const lines = lineCount(text);
  const shown = lineCount(head);
  const size = `${sizeWords(bytes)}, ${lines.toLocaleString("en-US")} lines`;
  const intro = `[${name} (${AGENT_ATTACHMENT_TYPE.TEXT}, ${size}) was attached: it is at ${path}, too large to inline, so read it from there. Its first ${shown === 1 ? "line" : `${shown} lines`}:]`;

  return `${intro}\n${inlinedFile(name, head)}`;
}

export function writtenTextBytes(file: AgentAttachment): number {
  const line = writtenTextLine(file.name, "", Buffer.from(file.data, "base64"));

  return Buffer.byteLength(line) + WRITTEN_PATH_BYTES;
}

function placedContent(
  text: string,
  attachments: readonly HandedFile[],
):
  | {
      readonly lead: ContentPart[];
      readonly words: ContentPart[];
      readonly rest: readonly HandedFile[];
    }
  | undefined {
  const placed = placedFiles(text, attachments, (file) => file.name);

  if (placed === undefined) return undefined;

  return {
    lead: placed.unplaced
      .filter((file) => IMAGE_TYPES.has(file.mediaType))
      .flatMap(handedFileParts),
    words: placed.runs.flatMap((run) => [
      ...(run.words.trim() === "" ? [] : [{ type: "text" as const, text: run.words }]),
      ...(run.file === undefined ? [] : attachedFileParts(run.file)),
    ]),
    rest: placed.unplaced.filter((file) => !IMAGE_TYPES.has(file.mediaType)),
  };
}

export function turnContent(
  text: string,
  attachments: readonly HandedFile[],
  mentioned?: string,
  sender?: string,
): string | UserContent {
  if (attachments.length === 0 && mentioned === undefined && sender === undefined) return text;
  const placed = placedContent(text, attachments);
  const rest = placed?.rest ?? attachments;
  const texts = rest.filter(isInlinedText);
  const others = rest.filter((file) => !isInlinedText(file));

  return [
    ...(sender === undefined ? [] : [{ type: "text" as const, text: sender }]),
    ...(placed?.lead ?? []),
    ...(placed?.words ?? (text === "" ? [] : [{ type: "text" as const, text }])),
    ...(mentioned === undefined ? [] : [{ type: "text" as const, text: mentioned }]),
    ...texts.flatMap(attachedFileParts),
    ...others.flatMap(handedFileParts),
  ];
}

export interface ReceivedMessage {
  readonly text: string;
  readonly words: string;
  readonly files: readonly FileUIPart[];
}

function inlinedFileOf(text: string): FileUIPart | undefined {
  const inlined = INLINED_FILE.exec(text);

  if (inlined === null) return undefined;
  const [, name = "", , file = ""] = inlined;

  return {
    type: "file",
    mediaType: AGENT_ATTACHMENT_TYPE.TEXT,
    filename: name,
    url: dataUrl(AGENT_ATTACHMENT_TYPE.TEXT, Buffer.from(file, "utf8").toString("base64")),
  };
}

function keptOnto(image: FileUIPart, text: string): FileUIPart | undefined {
  const kept = keptImageOfLine(image.filename ?? "", text);

  if (kept === undefined) return undefined;
  const url = "id" in kept ? "" : image.url;

  return { ...image, url, providerMetadata: keptImageMetadata(kept) };
}

export type MessageReceivedPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "file";
      readonly mediaType: string;
      readonly filename?: string;
      readonly url?: string;
    };

export function receivedMessage(received: {
  readonly message: string;
  readonly parts?: readonly MessageReceivedPart[] | undefined;
}): ReceivedMessage {
  if (received.parts === undefined) {
    return { text: received.message, words: received.message, files: [] };
  }

  const texts: string[] = [];
  const words: string[] = [];
  const files: FileUIPart[] = [];

  for (const [index, part] of received.parts.entries()) {
    if (part.type === "text") {
      if (index === 0 && received.parts.length > 1 && isSenderLabel(part.text)) continue;
      texts.push(part.text);
      const image = received.parts[index - 1]?.type === "file" ? files.at(-1) : undefined;
      const kept = image === undefined ? undefined : keptOnto(image, part.text);

      if (kept !== undefined) {
        files[files.length - 1] = kept;
        continue;
      }

      if (index > 0 && isMentionedText(part.text)) continue;
      const inlined = inlinedFileOf(part.text);

      if (inlined === undefined) words.push(part.text);
      else files.push(inlined);
      continue;
    }

    texts.push(fileMark(part.filename, part.mediaType));
    files.push({
      type: "file",
      mediaType: part.mediaType,
      ...(part.filename === undefined ? undefined : { filename: part.filename }),
      url: part.url ?? "",
    });
  }

  return {
    text: texts.join(COALESCED_LINE_SEPARATOR),
    words: words.join(COALESCED_LINE_SEPARATOR),
    files,
  };
}
