import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  INBOX_OPTION_MEDIA,
  type InboxOption,
  type InboxOptionFile,
  type InboxOptionMedia,
  type InboxOptionPage,
  knownOptionMedia,
  LINKED_MEDIA,
  type LinkedMedia,
  linkedMediaOf,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { parsedUrl } from "@repo/features/parsed-url";
import {
  OPTION_MEDIA_KIND,
  OptionMedia,
  type OptionMediaPiece,
  PAGE_THUMB_FIT,
  PageThumb,
} from "@repo/ui";
import { GLYPH, ImageOffIcon } from "@repo/ui/icons";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useRef, useState } from "react";
import { appPlatform } from "../app-platform.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useInboxPictureThumb } from "./inbox-pictures.js";
import { PAGE_SANDBOX } from "./page-sandbox.js";
import { askPageVersion } from "./page-section-ask.js";
import { PAGE_ROOM, usePageTheme } from "./page-theme.js";
import { useOpenLink, useOpenPlace } from "./use-open-link.js";

function isRecording(file: InboxOptionFile): boolean {
  return isVideoType(file.mediaType);
}

export function optionFileWords(label: string, file: InboxOptionFile, at: number): string {
  return `${label} · ${file.caption ?? `${at + 1}`}`;
}

function addressWords(url: string): string {
  return parsedUrl(url)?.host ?? url;
}

type FileOpeners = Map<string, () => void>;

function FileThumb({
  file,
  words,
  openers,
}: {
  file: InboxOptionFile;
  words: string;
  openers: FileOpeners;
}) {
  const thumb = useInboxPictureThumb(file.attachmentId, words, file.marks);

  if (thumb === undefined) openers.delete(file.attachmentId);
  else openers.set(file.attachmentId, thumb.open);
  const url = thumb?.state.kind === PICTURE_STATE.READY ? thumb.state.url : undefined;

  const gone =
    thumb?.state.kind === PICTURE_STATE.FAILED || thumb?.state.kind === PICTURE_STATE.MISSING;

  const heard = isAudioType(file.mediaType);
  const glyph = gone ? <ImageOffIcon /> : heard ? <GLYPH.SOUND_CLIP /> : undefined;

  return (
    <span ref={thumb?.anchor} className="block">
      <PageThumb
        fit={PAGE_THUMB_FIT.CONTAIN}
        image={isRecording(file) || heard ? undefined : url}
        video={isRecording(file) ? url : undefined}
        glyph={glyph}
      />
    </span>
  );
}

const LINKED_KIND: Record<
  LinkedMedia,
  typeof OPTION_MEDIA_KIND.PICTURE | typeof OPTION_MEDIA_KIND.RECORDING
> = {
  [LINKED_MEDIA.PICTURE]: OPTION_MEDIA_KIND.PICTURE,
  [LINKED_MEDIA.RECORDING]: OPTION_MEDIA_KIND.RECORDING,
};

function LinkThumb({ url }: { url: string }) {
  const [failedAt, setFailedAt] = useState<string | undefined>(undefined);
  const linked = failedAt === url ? undefined : linkedMediaOf(url);

  const glyph =
    failedAt === url ? (
      <ImageOffIcon />
    ) : linked === undefined ? (
      <GLYPH.OPEN_EXTERNALLY />
    ) : undefined;

  return (
    <PageThumb
      fit={PAGE_THUMB_FIT.CONTAIN}
      image={linked === LINKED_MEDIA.PICTURE ? url : undefined}
      video={linked === LINKED_MEDIA.RECORDING ? url : undefined}
      glyph={glyph}
      onMediaError={() => setFailedAt(url)}
    />
  );
}

function PageFrameThumb({ page }: { page: InboxOptionPage }) {
  const frame = useRef<HTMLIFrameElement>(null);
  usePageTheme(frame, PAGE_ROOM.OWN);

  return (
    <PageThumb
      frameRef={frame}
      frame={{
        title: `${page.title} preview`,
        src: appPlatform().pageFrameUrl({
          ...page.place,
          pageId: page.pageId,
          version: page.version,
        }),
        sandbox: PAGE_SANDBOX,
        lazy: true,
      }}
    />
  );
}

interface PieceDoors {
  readonly openers: FileOpeners;
  readonly openPage: (page: InboxOptionPage) => void;
  readonly openLink: (url: string) => void;
}

function pieceOf(
  option: InboxOption,
  piece: InboxOptionMedia,
  at: number,
  doors: PieceDoors,
): OptionMediaPiece {
  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE: {
      const words = optionFileWords(option.label, piece, at);

      return {
        kind: isRecording(piece) ? OPTION_MEDIA_KIND.RECORDING : OPTION_MEDIA_KIND.PICTURE,
        caption: piece.caption,
        thumb: <FileThumb file={piece} words={words} openers={doors.openers} />,
        onOpen: () => doors.openers.get(piece.attachmentId)?.(),
      };
    }

    case INBOX_OPTION_MEDIA.PAGE:
    case INBOX_OPTION_MEDIA.AGENT_PAGE:
      return {
        kind: OPTION_MEDIA_KIND.PAGE,
        caption: piece.title,
        thumb: <PageFrameThumb page={piece} />,
        mark: <EntityGlyph kind={ENTITY_KIND.PAGE} />,
        onOpen: () => doors.openPage(piece),
      };
    case INBOX_OPTION_MEDIA.LINK: {
      const linked = linkedMediaOf(piece.url);

      return {
        kind: linked === undefined ? OPTION_MEDIA_KIND.LINK : LINKED_KIND[linked],
        caption: piece.label ?? addressWords(piece.url),
        thumb: <LinkThumb url={piece.url} />,
        onOpen: () => doors.openLink(piece.url),
      };
    }
  }
}

export function OptionCardMedia({ option }: { option: InboxOption }): React.JSX.Element | null {
  const openPlace = useOpenPlace();
  const openLink = useOpenLink();
  const openers = useRef<FileOpeners>(new Map()).current;

  const doors: PieceDoors = {
    openers,
    openLink,
    openPage: (page) => {
      askPageVersion(page.pageId, page.version);
      openPlace?.({ kind: LINK_DESTINATION.PAGE, ...page.place, pageId: page.pageId });
    },
  };

  const pieces = knownOptionMedia(option).map((piece, at) => pieceOf(option, piece, at, doors));

  return <OptionMedia label={option.label} pieces={pieces} />;
}
