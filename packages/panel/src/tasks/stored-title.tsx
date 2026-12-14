import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type FeedAgent,
  type FeedEntry,
  feedEntryStartTitle,
  feedEntryStoredTitle,
  feedEntryTitle,
} from "@repo/features/inbox-feed-model";
import { START_TITLE_PIECE, type StartTitlePiece } from "@repo/features/inbox-wire";
import { LINK_PIECE, type LinkPiece } from "@repo/features/mention-link";
import { namedPlainLinks, type PlainLinkNames } from "@repo/features/place-chip-model";
import { storedTitle, storedTitlePieces } from "@repo/features/plain-words";
import { AttachmentRef } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode } from "react";
import { FileTypeIcon } from "./file-type-icon.js";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { usePlainLinkNames } from "./use-link-standing.js";

export interface DrawnTitle {
  readonly words: string;
  readonly drawn: ReactNode;
}

function pieceDrawn(piece: LinkPiece, doors: MentionDoors, links: PlainLinkNames): ReactNode {
  if (piece.kind === LINK_PIECE.WORDS) return piece.words;

  return (
    linkChip(piece.target, piece.label, doors) ??
    (piece.label === piece.target ? namedPlainLinks(piece.target, links) : piece.name)
  );
}

function storedTitleDrawn(title: string, doors: MentionDoors, links: PlainLinkNames): DrawnTitle {
  return {
    words: storedTitle(title, links),
    drawn: storedTitlePieces(title).map((piece, at) => (
      <Fragment key={at}>{pieceDrawn(piece, doors, links)}</Fragment>
    )),
  };
}

export function useStoredTitle(title: string): DrawnTitle {
  return storedTitleDrawn(title, useMentionDoors(), usePlainLinkNames());
}

function startPieceDrawn(
  piece: StartTitlePiece,
  doors: MentionDoors,
  links: PlainLinkNames,
): ReactNode {
  if (piece.kind !== START_TITLE_PIECE.FILE) return pieceDrawn(piece, doors, links);

  return (
    <ReplayPrivate>
      <AttachmentRef
        name={piece.name}
        glyph={piece.picture ? undefined : <FileTypeIcon name={piece.name} />}
        hint={false}
      />
    </ReplayPrivate>
  );
}

export function useFeedTitle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): DrawnTitle | undefined {
  const doors = useMentionDoors();
  const links = usePlainLinkNames();
  const stored = feedEntryStoredTitle(entry);

  if (stored !== undefined) {
    const drawn = storedTitleDrawn(stored, doors, links);

    return drawn.words === "" ? undefined : drawn;
  }

  const words = feedEntryTitle(entry, links);
  const started = feedEntryStartTitle(entry);

  if (words === undefined) return undefined;

  return {
    words,
    drawn:
      started === undefined
        ? words
        : started.map((piece, at) => (
            <Fragment key={at}>{startPieceDrawn(piece, doors, links)}</Fragment>
          )),
  };
}
