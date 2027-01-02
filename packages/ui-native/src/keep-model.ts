import { CONVERSATION_MEDIA_TYPE, MEDIA_EXTENSION } from "@repo/features/conversation-picture-wire";
import { PICTURE_TYPE } from "@repo/features/image-signature";
import { Predicate } from "effect";
import { GLYPH, type Glyph } from "./glyph.js";

export const KEPT_KIND = {
  PICTURE: "picture",
  VIDEO: "video",
  SOUND: "sound",
  FILE: "file",
} as const;

export type KeptKind = (typeof KEPT_KIND)[keyof typeof KEPT_KIND];

export const KEEP_ACT = {
  COPY: "copy",
  SAVE_TO_PHOTOS: "save-to-photos",
  SHARE: "share",
} as const;

export type KeepAct = (typeof KEEP_ACT)[keyof typeof KEEP_ACT];

export type Kept =
  | {
      readonly kind: typeof KEPT_KIND.PICTURE;
      readonly source: string;
      readonly name: string;
    }
  | {
      readonly kind: typeof KEPT_KIND.VIDEO;
      readonly source: string | RemoteVideo;
      readonly name: string;
      readonly plays?: boolean;
    }
  | {
      readonly kind: typeof KEPT_KIND.SOUND;
      readonly source: string;
      readonly name: string;
    }
  | {
      readonly kind: typeof KEPT_KIND.FILE;
      readonly source: string;
      readonly name: string;
      readonly mediaType: string;
    };

interface RemoteVideo {
  readonly uri: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

export interface HeldPicture {
  readonly mediaType: string;
  readonly base64: string;
  readonly extension: string;
}

const DECODED_PICTURE_EXTENSION: ReadonlyMap<string, string> = new Map([
  [CONVERSATION_MEDIA_TYPE.PNG, MEDIA_EXTENSION[CONVERSATION_MEDIA_TYPE.PNG]],
  [CONVERSATION_MEDIA_TYPE.JPEG, MEDIA_EXTENSION[CONVERSATION_MEDIA_TYPE.JPEG]],
  [PICTURE_TYPE.GIF, "gif"],
  [CONVERSATION_MEDIA_TYPE.WEBP, MEDIA_EXTENSION[CONVERSATION_MEDIA_TYPE.WEBP]],
  ["image/heic", "heic"],
  ["image/heif", "heif"],
]);

const SHARED_PICTURE_EXTENSION: ReadonlyMap<string, string> = new Map([["image/svg+xml", "svg"]]);

export const PICTURE_FILE_EXTENSIONS: readonly string[] = [
  ...DECODED_PICTURE_EXTENSION.values(),
  ...SHARED_PICTURE_EXTENSION.values(),
];

const FILE_SCHEME = "file://";

const WEB_ADDRESS = /^https?:\/\//iu;

const FILE_EXTENSION = /^[a-z0-9]+$/iu;

const PICTURE_DATA = /^data:(image\/[a-z0-9.+-]+);base64,([^#]+)/iu;

const PHOTOS_VIDEO_EXTENSION = ".mp4";

const TEXT_TYPE = "text/";

export const KEEP_WORDS = {
  [KEEP_ACT.COPY]: "Copy",
  [KEEP_ACT.SAVE_TO_PHOTOS]: "Save to Photos",
  [KEEP_ACT.SHARE]: "Share…",
} as const satisfies Record<KeepAct, string>;

export const KEEP_SYMBOL = {
  [KEEP_ACT.COPY]: GLYPH.COPY,
  [KEEP_ACT.SAVE_TO_PHOTOS]: GLYPH.SAVE,
  [KEEP_ACT.SHARE]: GLYPH.SHARE,
} as const satisfies Record<KeepAct, Glyph>;

export function heldPicture(source: string): HeldPicture | undefined {
  const match = PICTURE_DATA.exec(source);

  if (match === null) return undefined;
  const mediaType = (match[1] ?? "").toLowerCase();

  const extension =
    DECODED_PICTURE_EXTENSION.get(mediaType) ?? SHARED_PICTURE_EXTENSION.get(mediaType);

  return extension === undefined ? undefined : { mediaType, base64: match[2] ?? "", extension };
}

export function pictureExtension(mediaType: string): string | undefined {
  const type = mediaType.toLowerCase();

  return DECODED_PICTURE_EXTENSION.get(type) ?? SHARED_PICTURE_EXTENSION.get(type);
}

function fileExtension(source: string): string | undefined {
  const cut = source.search(/[?#]/u);
  const path = cut === -1 ? source : source.slice(0, cut);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot === -1 ? "" : name.slice(dot + 1);

  return FILE_EXTENSION.test(extension) ? extension : undefined;
}

const DECODED_PICTURE_ACTS = [KEEP_ACT.COPY, KEEP_ACT.SAVE_TO_PHOTOS, KEEP_ACT.SHARE] as const;

function decodedExtension(extension: string): boolean {
  return [...DECODED_PICTURE_EXTENSION.values()].includes(extension.toLowerCase());
}

function sharedExtension(extension: string): boolean {
  return [...SHARED_PICTURE_EXTENSION.values()].includes(extension.toLowerCase());
}

function pictureActs(source: string): readonly KeepAct[] {
  const web = WEB_ADDRESS.test(source);

  const extension =
    web || source.startsWith(FILE_SCHEME) ? fileExtension(source) : heldPicture(source)?.extension;

  if (extension !== undefined && sharedExtension(extension)) return [KEEP_ACT.SHARE];

  return web || (extension !== undefined && decodedExtension(extension))
    ? DECODED_PICTURE_ACTS
    : [];
}

export function keepActs(kept: Kept): readonly KeepAct[] {
  switch (kept.kind) {
    case KEPT_KIND.PICTURE:
      return pictureActs(kept.source);
    case KEPT_KIND.VIDEO:
      return (
        Predicate.isString(kept.source)
          ? kept.source.toLowerCase().endsWith(PHOTOS_VIDEO_EXTENSION)
          : kept.plays === true
      )
        ? [KEEP_ACT.SAVE_TO_PHOTOS, KEEP_ACT.SHARE]
        : [KEEP_ACT.SHARE];
    case KEPT_KIND.SOUND:
      return [KEEP_ACT.SHARE];
    case KEPT_KIND.FILE:
      return kept.mediaType.startsWith(TEXT_TYPE)
        ? [KEEP_ACT.COPY, KEEP_ACT.SHARE]
        : [KEEP_ACT.SHARE];
  }
}
