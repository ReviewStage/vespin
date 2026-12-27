import { randomUUID } from "node:crypto";
import {
  type ContentBlock,
  IMAGE_MEDIA_TYPE,
  INPUT_LINE,
  type InputLine,
} from "@repo/agent-runner/protocol";
import type { RunnerLineFile, StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import { AGENT_ATTACHMENT_TYPE, AGENT_BOUNDS } from "@repo/features/agent-wire";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import type { SandboxFile } from "@repo/sandbox";
import type { UserContent } from "ai";
import { Predicate, Schema } from "effect";
import {
  missedFileSwap,
  type StoredFileBody,
  storedFileOf,
  unreachedFileLine,
  writtenFileLine,
  writtenTextLine,
} from "../attached-files.js";
import { ATTACHMENT_FILE_MODE, type MachineLayout } from "../machine/agent-machine.js";
import type { SessionMessage } from "../sessions/agent-sessions.js";
import { COMMAND_ROUTE, type CommandRoute } from "./harness-commands.js";
import { fileBlocksBytes } from "./replay-summary.js";
import type { RunnerContext } from "./runner-context.js";

const isImageMediaType = Schema.is(Schema.Literals(Object.values(IMAGE_MEDIA_TYPE)));

const ATTACHMENT_NAME_CHARS = 80;

type MessageLine = Extract<InputLine, { readonly type: typeof INPUT_LINE.MESSAGE }> & {
  readonly uuid: string;
};

export type RunnerFile = SandboxFile | StoredRunnerLineFile;

export interface RunnerMessage {
  readonly line: MessageLine;
  readonly files: readonly RunnerFile[];
  readonly fetches: boolean;
  readonly spoken: boolean;
  readonly timeZone: string | undefined;
  readonly turnId: string | undefined;
}

type RoutedContentResult = {
  readonly content: readonly ContentBlock[];
  readonly compact?: true;
  readonly goal?: true;
};

export function routedContent(
  route: CommandRoute,
  ahead: readonly ContentBlock[],
  content: readonly ContentBlock[],
): RoutedContentResult {
  switch (route) {
    case COMMAND_ROUTE.WORDS:
      return { content: [...ahead, ...content] };
    case COMMAND_ROUTE.ESCAPED:
      return { content: [...content, ...ahead] };
    case COMMAND_ROUTE.BARE:
      return { content };
    case COMMAND_ROUTE.COMPACT:
      return { content, compact: true };
    case COMMAND_ROUTE.GOAL:
      return { content, goal: true };
  }
}

export function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n");
}

export function besideBytes(
  turnText: string | undefined,
  content: readonly ContentBlock[],
): number {
  const words = [
    turnText ?? "",
    ...content.flatMap((block) => (block.type === "text" ? [block.text] : [])),
  ];

  const files = content.filter((block) => block.type !== "text").length;

  return new TextEncoder().encode(words.join("\n\n")).byteLength + fileBlocksBytes(files);
}

function attachmentFileName(name: string, at: number): string {
  const safe = name.replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[.-]+/u, "");
  const dot = safe.lastIndexOf(".");
  const extension = dot > 0 ? safe.slice(dot).slice(0, 16) : "";

  const stem = (dot > 0 ? safe.slice(0, dot) : safe).slice(
    0,
    ATTACHMENT_NAME_CHARS - extension.length,
  );

  return `${at + 1}-${stem === "" ? "attachment" : stem}${extension}`;
}

type RunnerContentResult = {
  readonly content: readonly ContentBlock[];
  readonly files: readonly RunnerFile[];
};

interface RunnerFiles {
  readonly harness: string;
  readonly lineId: string;
  readonly attachments: string;
  readonly fetches: boolean;
  readonly fileImages?: boolean | undefined;
}

function storedFileBlock(
  part: Extract<UserContent[number], { readonly type: "file" }>,
  path: string,
  stored: StoredFileBody,
  fetches: boolean,
): ContentBlock {
  const name = part.filename ?? "a file";

  return {
    type: "text" as const,
    text:
      fetches || stored.byteCount <= AGENT_BOUNDS.MAX_FILE_BYTES
        ? writtenFileLine(name, part.mediaType, path, stored.byteCount)
        : unreachedFileLine(name, part.mediaType, stored.byteCount),
  };
}

export function runnerContent(message: string | UserContent, at: RunnerFiles): RunnerContentResult {
  if (Predicate.isString(message)) {
    return { content: [{ type: "text", text: message }], files: [] };
  }

  const files: RunnerFile[] = [];
  let inlineImageBytes = 0;

  const content = message.flatMap((part, index): ContentBlock[] => {
    if (part.type === "text") return [{ type: "text" as const, text: part.text }];

    if (part.type !== "file" && part.type !== "image") return [];
    const kept = part.type === "file" ? storedFileOf(part.providerOptions) : undefined;

    if (part.type === "file" && kept !== undefined) {
      const path = `${at.attachments}/${at.lineId}/${attachmentFileName(part.filename ?? "", index)}`;

      if (at.fileImages === true && at.fetches && isImageMediaType(part.mediaType)) {
        files.push({ path, mode: ATTACHMENT_FILE_MODE, ...kept });

        return [
          {
            type: "image" as const,
            source: { type: "file" as const, media_type: part.mediaType, path },
          },
        ];
      }

      const block = storedFileBlock(part, path, kept, at.fetches);

      if (at.fetches || kept.byteCount <= AGENT_BOUNDS.MAX_FILE_BYTES) {
        files.push({ path, mode: ATTACHMENT_FILE_MODE, ...kept });
      }

      return [block];
    }

    const mediaType = part.type === "file" ? part.mediaType : (part.mediaType ?? "");
    const data = part.type === "file" ? part.data : part.image;
    const base64 = base64Of(data);

    if (isImageMediaType(mediaType) && base64 !== undefined) {
      const contents = new Uint8Array(Buffer.from(base64, "base64"));

      if (inlineImageBytes + contents.byteLength > AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) {
        const name = part.type === "file" ? (part.filename ?? "image") : "image";
        const path = `${at.attachments}/${at.lineId}/${attachmentFileName(name, index)}`;
        files.push({ path, contents, mode: ATTACHMENT_FILE_MODE });

        if (at.fileImages === true && at.fetches) {
          return [
            {
              type: "image" as const,
              source: { type: "file" as const, media_type: mediaType, path },
            },
          ];
        }

        return [
          {
            type: "text" as const,
            text: writtenFileLine(name, mediaType, path, contents.byteLength),
          },
        ];
      }

      inlineImageBytes += contents.byteLength;

      return [
        {
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: mediaType,
            data: base64,
          },
        },
      ];
    }

    const name = part.type === "file" ? (part.filename ?? "a file") : "an image";

    if (base64 === undefined) {
      return [
        {
          type: "text" as const,
          text: `[${name} (${mediaType}) was attached but cannot be passed to ${at.harness}]`,
        },
      ];
    }

    const path = `${at.attachments}/${at.lineId}/${attachmentFileName(name, index)}`;
    const contents = new Uint8Array(Buffer.from(base64, "base64"));
    files.push({ path, contents, mode: ATTACHMENT_FILE_MODE });

    return [
      {
        type: "text" as const,
        text:
          mediaType === AGENT_ATTACHMENT_TYPE.TEXT
            ? writtenTextLine(name, path, contents)
            : writtenFileLine(name, mediaType, path, contents.byteLength),
      },
    ];
  });

  return { content, files };
}

type PartData =
  | Extract<UserContent[number], { readonly type: "file" }>["data"]
  | Extract<UserContent[number], { readonly type: "image" }>["image"];

function base64Of(data: PartData): string | undefined {
  if (data instanceof Uint8Array) return Buffer.from(data).toString("base64");

  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("base64");
  const text = data instanceof URL ? data.href : Predicate.isString(data) ? data : undefined;

  if (text === undefined) return undefined;

  if (text.startsWith("data:")) {
    const comma = text.indexOf(",");

    return comma < 0 || !text.slice(0, comma).endsWith(";base64")
      ? undefined
      : text.slice(comma + 1);
  }

  return /^[A-Za-z0-9+/=\s]+$/u.test(text) ? text : undefined;
}

export function isStoredRunnerFile(
  file: RunnerFile | RunnerLineFile,
): file is StoredRunnerLineFile {
  return "blobKey" in file;
}

function wordsMissed(words: string, missed: readonly string[]): string {
  return missed.reduce((text, path) => {
    const swap = missedFileSwap(path);

    return text.replaceAll(swap.written, swap.missed);
  }, words);
}

function contentMissed(
  content: readonly ContentBlock[],
  missed: readonly string[],
): ContentBlock[] {
  return content.map((block): ContentBlock => {
    if (block.type === "text") return { ...block, text: wordsMissed(block.text, missed) };

    if (block.source.type === "file" && missed.includes(block.source.path)) {
      const name = block.source.path.slice(block.source.path.lastIndexOf("/") + 1);

      return {
        type: "text",
        text: `[${name} (${block.source.media_type}) was attached, but it could not be passed to this machine]`,
      };
    }

    return block;
  });
}

export function lineMissed(line: InputLine, missed: readonly string[]): InputLine {
  if (missed.length === 0 || line.type !== INPUT_LINE.MESSAGE) return line;

  return { ...line, content: contentMissed(line.content, missed) };
}

export function messageMissed(message: RunnerMessage, missed: readonly string[]): RunnerMessage {
  if (missed.length === 0) return message;

  return {
    ...message,
    line: { ...message.line, content: contentMissed(message.line.content, missed) },
  };
}

export const messageLine = (
  ctx: RunnerContext,
  message: SessionMessage,
  layout: MachineLayout,
): RunnerMessage => {
  const uuid = message.lineId ?? randomUUID();

  const { content, files } = runnerContent(message.message, {
    harness: HARNESS_SPEC[ctx.harness.harness].name,
    lineId: uuid,
    attachments: layout.attachments,
    fetches: layout.fetchesFiles,
    fileImages: layout.fileImages,
  });

  return {
    line: {
      type: INPUT_LINE.MESSAGE,
      uuid,
      ...(message.thread === undefined ? undefined : { thread: message.thread }),
      content,
    },
    files,
    fetches: layout.fetchesFiles,
    spoken: message.spoken === true,
    timeZone: message.timeZone,
    turnId: message.turnId,
  };
};
