import type { DatabaseServices } from "@repo/database/core/query";
import {
  dataUrl,
  type HandedFile,
  inlinedFile,
  type KeptImage,
  keptImageLine,
  textOf,
} from "@repo/database/models/attached-file-parts";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachment,
  isInlinedText,
} from "@repo/features/agent-wire";
import { placedFiles } from "@repo/features/file-marker";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { WireBoundaryInput } from "@repo/wire";
import type { UserContent } from "ai";
import { Effect, Option, Schema } from "effect";
import { keepPictureNote } from "../storage/attachment-keeps.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";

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
    (note): KeptImage => {
      if (!("picture" in note)) return { omitted: note.omitted };
      const { id, width, height } = note.picture;

      return { id, width, height };
    },
  );
}

export function keptHandedImages(
  target: ConversationTarget,
  files: readonly HandedFile[],
): Effect.Effect<readonly HandedFile[], TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.forEach(files, (file) =>
    KEPT_IMAGE_TYPES.has(file.mediaType) && file.kept === undefined
      ? Effect.map(keptImage(target, file), (kept): HandedFile => ({ ...file, kept }))
      : Effect.succeed<HandedFile>(file),
  );
}

const SENDER_LABEL_LEAD = "[sender: ";

const SENDER_LABEL_TAIL = ", a teammate]";

export function senderLabel(teammate: string): string {
  return `${SENDER_LABEL_LEAD}${teammate}${SENDER_LABEL_TAIL}`;
}

export const STORED_FILE_OPTION = "vespinStoredFile";

const StoredFileOptionSchema = Schema.Struct({
  [STORED_FILE_OPTION]: Schema.Struct({ blobKey: Schema.String, byteCount: Schema.Int }),
});

const readStoredFileOption = Schema.decodeUnknownOption(StoredFileOptionSchema);

export interface StoredFileBody {
  readonly blobKey: string;
  readonly byteCount: number;
}

export function storedFileOf(providerOptions: WireBoundaryInput): StoredFileBody | undefined {
  return Option.getOrUndefined(
    Option.map(readStoredFileOption(providerOptions), (read) => read[STORED_FILE_OPTION]),
  );
}

function filePartOf(file: HandedFile): ContentPart {
  const part = { type: "file" as const, mediaType: file.mediaType, filename: file.name };

  if (file.stored === undefined) return { ...part, data: dataUrl(file.mediaType, file.data) };
  const { blobKey, byteCount } = file.stored;

  return { ...part, data: "", providerOptions: { [STORED_FILE_OPTION]: { blobKey, byteCount } } };
}

function handedFileParts(file: HandedFile): ContentPart[] {
  return [
    filePartOf(file),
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

function sizeWords(byteCount: number): string {
  return `${byteCount.toLocaleString("en-US")} bytes`;
}

function writtenFileTail(path: string): string {
  return ` was attached: it is at ${path}, read it from there with your own tools]`;
}

const MISSED_FILE_TAIL = " was attached, but it could not be passed to this machine]";

export function writtenFileLine(
  name: string,
  mediaType: string,
  path: string,
  byteCount: number,
): string {
  return `[${name} (${mediaType}, ${sizeWords(byteCount)})${writtenFileTail(path)}`;
}

export interface FileWordsSwap {
  readonly written: string;
  readonly missed: string;
}

export function missedFileSwap(path: string): FileWordsSwap {
  return { written: writtenFileTail(path), missed: MISSED_FILE_TAIL };
}

export function unreachedFileLine(name: string, mediaType: string, byteCount: number): string {
  return `[${name} (${mediaType}, ${sizeWords(byteCount)}) was attached, but it is too large to reach this machine; updating ${PRODUCT_NAME} on it lets such files through]`;
}

export function writtenTextLine(name: string, path: string, bytes: Uint8Array): string {
  const text = Buffer.from(bytes).toString("utf8");
  const head = headOf(text);
  const lines = lineCount(text);
  const shown = lineCount(head);
  const size = `${sizeWords(bytes.byteLength)}, ${lines.toLocaleString("en-US")} lines`;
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

export type MessageReceivedPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "file";
      readonly mediaType: string;
      readonly filename?: string;
      readonly url?: string;
    };
