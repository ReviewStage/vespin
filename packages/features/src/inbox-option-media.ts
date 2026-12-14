import { isVideoType } from "./conversation-picture-wire.js";
import { INBOX_OPTION_MEDIA, type InboxOptionMedia } from "./inbox-wire.js";

export const OPTION_MEDIA_KIND = {
  PICTURE: "picture",
  RECORDING: "recording",
  PAGE: "page",
  LINK: "link",
} as const;

export type OptionMediaKind = (typeof OPTION_MEDIA_KIND)[keyof typeof OPTION_MEDIA_KIND];

export const OPTION_MEDIA_KIND_WORD: Record<OptionMediaKind, string> = {
  [OPTION_MEDIA_KIND.PICTURE]: "Picture",
  [OPTION_MEDIA_KIND.RECORDING]: "Recording",
  [OPTION_MEDIA_KIND.PAGE]: "Page",
  [OPTION_MEDIA_KIND.LINK]: "Link",
};

function filled(words: string | undefined): string | undefined {
  const trimmed = words?.trim();

  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

export function optionMediaAddressWords(url: string): string {
  try {
    const host = new URL(url).host;

    return host === "" ? url : host;
  } catch {
    return url;
  }
}

function optionMediaKind(piece: InboxOptionMedia): OptionMediaKind {
  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE:
      return isVideoType(piece.mediaType) ? OPTION_MEDIA_KIND.RECORDING : OPTION_MEDIA_KIND.PICTURE;
    case INBOX_OPTION_MEDIA.PAGE:
      return OPTION_MEDIA_KIND.PAGE;
    case INBOX_OPTION_MEDIA.LINK:
      return OPTION_MEDIA_KIND.LINK;
  }
}

export function optionMediaCaption(kind: OptionMediaKind, caption: string | undefined): string {
  return filled(caption) ?? OPTION_MEDIA_KIND_WORD[kind];
}

export interface OptionMediaInfo {
  readonly kind: OptionMediaKind;
  readonly caption: string;
  readonly givenCaption: string | undefined;
}

export function optionMediaInfo(piece: InboxOptionMedia): OptionMediaInfo {
  const kind = optionMediaKind(piece);

  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE: {
      const givenCaption = filled(piece.caption);

      return { kind, caption: givenCaption ?? OPTION_MEDIA_KIND_WORD[kind], givenCaption };
    }

    case INBOX_OPTION_MEDIA.PAGE: {
      const givenCaption = filled(piece.title);

      return { kind, caption: givenCaption ?? OPTION_MEDIA_KIND_WORD[kind], givenCaption };
    }

    case INBOX_OPTION_MEDIA.LINK: {
      const givenCaption = filled(piece.label);

      return {
        kind,
        caption:
          givenCaption ??
          filled(optionMediaAddressWords(piece.url)) ??
          OPTION_MEDIA_KIND_WORD[kind],
        givenCaption,
      };
    }
  }
}
