import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  type AgentAttachment,
  type AgentAttachmentType,
  agentAttachmentTypeOf,
  spellsText,
} from "@repo/features/agent-wire";
import {
  ATTACHMENT_VIEW,
  type AttachmentView,
  attachmentView,
} from "@repo/features/attachment-model";
import { sniffImageType } from "@repo/features/image-signature";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { measuredMedia, sniffMediaType, startsLikePdf } from "@repo/features/media-signature";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { failureKind } from "@repo/runtime/effect";
import { Duration, Effect, Option } from "effect";
import type { KeptFiles } from "../agents/coder-host/start.js";
import { FAN_OUT } from "../fan-out.js";
import { keepLandedMedia } from "../storage/attachment-keeps.js";
import {
  landStream,
  reserveAttachmentUpload,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import type { SlackWorkspaceBot } from "./slack-bot.js";
import type { SharedFile } from "./slack-event-callback.js";

const SHARED_IMAGE_TYPES: ReadonlySet<string> = new Set(Object.values(INBOX_IMAGE_TYPE));

const IMAGE_TYPE_PREFIX = "image/";

const SHARED_PDF = { TYPE: "application/pdf", EXTENSION: ".pdf" } as const;

const SHARED_FILE_NAME = { IMAGE: "image", PDF: "document.pdf", FILE: "file" } as const;

const SHARED_KIND = { IMAGE: "image", PDF: "pdf", FILE: "file", MEDIA: "media" } as const;

type SharedKind = (typeof SHARED_KIND)[keyof typeof SHARED_KIND];

const SHARED_FILE_BYTES = Math.max(AGENT_BOUNDS.MAX_TEXT_BYTES, AGENT_BOUNDS.MAX_FILE_BYTES);

const PLAYED_MIME_PREFIXES = ["video/", "audio/"] as const;

const UNTYPED_FILE = "application/octet-stream";

const SHARED_MEDIA_KEEP_WAIT = Duration.seconds(240);

const SHARED_THUMBNAILS = [
  "thumb_1024",
  "thumb_960",
  "thumb_800",
  "thumb_720",
  "thumb_480",
  "thumb_360",
] as const;

function sharedImageUrls(file: SharedFile): readonly string[] {
  if (file.mimetype?.startsWith(IMAGE_TYPE_PREFIX) !== true) return [];

  const whole =
    SHARED_IMAGE_TYPES.has(file.mimetype) &&
    file.size !== undefined &&
    file.size <= AGENT_BOUNDS.MAX_IMAGE_BYTES
      ? [file.url_private_download]
      : [];

  return [...whole, ...SHARED_THUMBNAILS.map((thumbnail) => file[thumbnail])].filter(
    (url) => url !== undefined,
  );
}

function sharedPdfUrl(file: SharedFile): string | undefined {
  const pdf =
    file.mimetype === SHARED_PDF.TYPE ||
    (file.mimetype === undefined &&
      file.name?.toLowerCase().endsWith(SHARED_PDF.EXTENSION) === true);

  if (!pdf || (file.size !== undefined && file.size > AGENT_BOUNDS.MAX_PDF_BYTES)) return undefined;

  return file.url_private_download;
}

function sharedFileUrl(file: SharedFile): string | undefined {
  if (file.size !== undefined && file.size > SHARED_FILE_BYTES) return undefined;

  return file.url_private_download;
}

function storableMedia(file: SharedFile): boolean {
  return (
    file.url_private_download !== undefined &&
    file.size !== undefined &&
    file.size <= MAX_MEDIA_FILE_BYTES &&
    PLAYED_MIME_PREFIXES.some((prefix) => file.mimetype?.startsWith(prefix) === true)
  );
}

function sharedKindOf(file: SharedFile): SharedKind | undefined {
  if (sharedImageUrls(file).length > 0) return SHARED_KIND.IMAGE;

  if (sharedPdfUrl(file) !== undefined) return SHARED_KIND.PDF;

  if (sharedFileUrl(file) !== undefined) return SHARED_KIND.FILE;

  return storableMedia(file) ? SHARED_KIND.MEDIA : undefined;
}

export function readableFile(file: SharedFile): boolean {
  return sharedKindOf(file) !== undefined;
}

function sharedFileName(file: SharedFile, unnamed: string): string {
  const name = (file.name ?? "")
    .replace(/[\r\n]+/gu, " ")
    .slice(0, AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS)
    .trim();

  return name === "" ? unnamed : name;
}

function downloaded(bot: SlackWorkspaceBot, url: string, maxBytes: number) {
  return bot.download(url, maxBytes).pipe(
    Effect.catchTag("SlackFileFailure", (failure) =>
      Effect.as(
        Effect.logWarning("a shared Slack file was not read, so the agent goes without it", {
          failure: failureKind(failure),
        }),
        Option.none<Uint8Array>(),
      ),
    ),
  );
}

const readSharedImage = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  file: SharedFile,
  room: number,
) {
  for (const url of sharedImageUrls(file)) {
    const read = yield* downloaded(bot, url, Math.min(room, AGENT_BOUNDS.MAX_IMAGE_BYTES));

    if (Option.isNone(read)) continue;
    const mediaType = sniffImageType(read.value);

    if (mediaType !== undefined) return Option.some({ bytes: read.value, mediaType });
  }

  return Option.none();
});

interface SharedRead {
  readonly bytes: Uint8Array;
  readonly mediaType: AgentAttachment["mediaType"];
}

const readSharedPdf = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  url: string,
  room: number,
) {
  const read = yield* downloaded(bot, url, Math.min(room, AGENT_BOUNDS.MAX_PDF_BYTES));

  if (Option.isNone(read) || !startsLikePdf(read.value)) return Option.none();

  return Option.some({ bytes: read.value, mediaType: AGENT_ATTACHMENT_TYPE.PDF });
});

const PLAYED_VIEWS: ReadonlySet<AttachmentView> = new Set([
  ATTACHMENT_VIEW.VIDEO,
  ATTACHMENT_VIEW.AUDIO,
]);

function playedMediaType(bytes: Uint8Array): AgentAttachmentType | undefined {
  const sniffed = sniffMediaType(bytes);
  const measured = sniffed === undefined ? undefined : measuredMedia(bytes, sniffed);

  if (measured === undefined) return undefined;
  const view = attachmentView({ name: "", mediaType: measured.contentType, url: "" });

  return PLAYED_VIEWS.has(view) ? agentAttachmentTypeOf(measured.contentType) : undefined;
}

const readSharedFile = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  url: string,
  room: number,
) {
  const read = yield* downloaded(bot, url, Math.min(room, SHARED_FILE_BYTES));

  if (Option.isNone(read) || read.value.byteLength === 0) return Option.none();
  const bytes = read.value;

  const text = bytes.byteLength <= AGENT_BOUNDS.MAX_TEXT_BYTES && spellsText(bytes);
  const played = text ? undefined : playedMediaType(bytes);

  return Option.some({
    bytes,
    mediaType: text ? AGENT_ATTACHMENT_TYPE.TEXT : (played ?? AGENT_ATTACHMENT_TYPE.OTHER),
  });
});

const SHARED_UNNAMED = {
  [SHARED_KIND.IMAGE]: SHARED_FILE_NAME.IMAGE,
  [SHARED_KIND.PDF]: SHARED_FILE_NAME.PDF,
  [SHARED_KIND.FILE]: SHARED_FILE_NAME.FILE,
  [SHARED_KIND.MEDIA]: SHARED_FILE_NAME.FILE,
} as const satisfies Record<SharedKind, string>;

function readShared(
  bot: SlackWorkspaceBot,
  file: SharedFile,
  kind: SharedKind,
  room: number,
): Effect.Effect<Option.Option<SharedRead>> {
  const url = kind === SHARED_KIND.PDF ? sharedPdfUrl(file) : sharedFileUrl(file);

  if (kind === SHARED_KIND.IMAGE) return readSharedImage(bot, file, room);

  if (url === undefined) return Effect.succeedNone;

  return kind === SHARED_KIND.PDF ? readSharedPdf(bot, url, room) : readSharedFile(bot, url, room);
}

interface SharedFilesRead {
  readonly attachments: readonly AgentAttachment[];
  readonly stored: readonly SharedFile[];
}

function storedWhenOverRoom(file: SharedFile, kind: SharedKind, room: number): boolean {
  if (kind === SHARED_KIND.MEDIA) return true;

  return (
    kind === SHARED_KIND.FILE && storableMedia(file) && file.size !== undefined && file.size > room
  );
}

export const sharedFiles = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  files: readonly SharedFile[],
) {
  const attachments: AgentAttachment[] = [];
  const stored: SharedFile[] = [];
  let bytesTogether = 0;

  for (const file of files) {
    if (attachments.length + stored.length === AGENT_BOUNDS.MAX_ATTACHMENTS) break;
    const kind = sharedKindOf(file);

    if (kind === undefined) continue;
    const room = AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES - bytesTogether;

    if (storedWhenOverRoom(file, kind, room)) {
      stored.push(file);
      continue;
    }

    const read = yield* readShared(bot, file, kind, room);

    if (Option.isNone(read)) continue;
    const { bytes, mediaType } = read.value;
    bytesTogether += bytes.byteLength;
    const data = Buffer.from(bytes).toString("base64");
    attachments.push({ name: sharedFileName(file, SHARED_UNNAMED[kind]), mediaType, data });
  }

  return { attachments, stored } satisfies SharedFilesRead;
});

const keptSharedFile = (bot: SlackWorkspaceBot, target: ConversationTarget, file: SharedFile) =>
  Effect.gen(function* () {
    const url = file.url_private_download;

    if (url === undefined) return [];
    const reserved = yield* reserveAttachmentUpload;
    const terms = { contentType: file.mimetype ?? UNTYPED_FILE, maxBytes: MAX_MEDIA_FILE_BYTES };

    const landed = Option.flatten(
      Option.flatten(
        yield* bot
          .downloadInto(url, MAX_MEDIA_FILE_BYTES, (body) =>
            landStream(reserved.blobKey, body, terms),
          )
          .pipe(Effect.timeoutOption(SHARED_MEDIA_KEEP_WAIT)),
      ),
    );

    if (Option.isNone(landed)) return [];
    const name = sharedFileName(file, SHARED_FILE_NAME.FILE);

    return Option.toArray(yield* keepLandedMedia(target, { name, reserved, landed: landed.value }));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("a shared Slack file was not kept", { failure: failureKind(failure) }),
        [],
      ),
    ),
  );

export function keptSharedFiles(bot: SlackWorkspaceBot, files: readonly SharedFile[]): KeptFiles {
  return (target) =>
    files.length === 0
      ? Effect.succeed([])
      : withAttachmentUploads(
          Effect.map(
            Effect.forEach(files, (file) => keptSharedFile(bot, target, file), {
              concurrency: FAN_OUT.STORAGE,
            }),
            (kept) => kept.flat(),
          ),
        );
}
