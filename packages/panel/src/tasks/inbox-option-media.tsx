import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { optionMediaInfo } from "@repo/features/inbox-option-media";
import {
  INBOX_OPTION_MEDIA,
  type InboxOption,
  type InboxOptionFile,
  type InboxOptionMedia,
  type InboxOptionPage,
  knownOptionMedia,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { OptionMedia, type OptionMediaPiece, PAGE_THUMB_FIT, PageThumb } from "@repo/ui";
import { GLYPH, ImageOffIcon } from "@repo/ui/icons";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { useRef } from "react";
import { appPlatform } from "../app-platform.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useInboxPictureThumb } from "./inbox-pictures.js";
import { PAGE_SANDBOX } from "./page-sandbox.js";
import { PAGE_ROOM, usePageTheme } from "./page-theme.js";
import { useOpenLink, useOpenPlace } from "./use-open-link.js";

function isRecording(file: InboxOptionFile): boolean {
  return isVideoType(file.mediaType);
}

function fileWords(label: string, caption: string | undefined, at: number): string {
  return `${label} · ${caption ?? `${at + 1}`}`;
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
  const { kind, caption, givenCaption } = optionMediaInfo(piece);

  switch (piece.type) {
    case INBOX_OPTION_MEDIA.FILE: {
      const words = fileWords(option.label, givenCaption, at);

      return {
        kind,
        caption,
        thumb: <FileThumb file={piece} words={words} openers={doors.openers} />,
        onOpen: () => doors.openers.get(piece.attachmentId)?.(),
      };
    }

    case INBOX_OPTION_MEDIA.PAGE:
      return {
        kind,
        caption,
        thumb: <PageFrameThumb page={piece} />,
        mark: <EntityGlyph kind={ENTITY_KIND.PAGE} />,
        onOpen: () => doors.openPage(piece),
      };
    case INBOX_OPTION_MEDIA.LINK:
      return {
        kind,
        caption,
        thumb: <PageThumb glyph={<GLYPH.OPEN_EXTERNALLY />} />,
        onOpen: () => doors.openLink(piece.url),
      };
  }
}

export function OptionCardMedia({ option }: { option: InboxOption }): React.JSX.Element | null {
  const openPlace = useOpenPlace();
  const openLink = useOpenLink();
  const openers = useRef<FileOpeners>(new Map()).current;

  const doors: PieceDoors = {
    openers,
    openLink,
    openPage: (page) =>
      openPlace?.({
        kind: LINK_DESTINATION.PAGE,
        taskId: page.place.taskId,
        pageId: page.pageId,
      }),
  };

  const pieces = knownOptionMedia(option).map((piece, at) => pieceOf(option, piece, at, doors));

  return <OptionMedia label={option.label} pieces={pieces} />;
}
