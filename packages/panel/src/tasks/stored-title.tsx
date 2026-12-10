import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type FeedAgent,
  type FeedEntry,
  feedEntryStoredTitle,
  feedEntryTitle,
} from "@repo/features/inbox-feed-model";
import { LINK_PIECE, type LinkPiece } from "@repo/features/mention-link";
import { namedPlainLinks, type PlainLinkNames } from "@repo/features/place-chip-model";
import { storedTitle, storedTitlePieces } from "@repo/features/plain-words";
import { Fragment, type ReactNode } from "react";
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

export function useStoredTitle(title: string): DrawnTitle {
  const doors = useMentionDoors();
  const links = usePlainLinkNames();

  return {
    words: storedTitle(title, links),
    drawn: storedTitlePieces(title).map((piece, at) => (
      <Fragment key={at}>{pieceDrawn(piece, doors, links)}</Fragment>
    )),
  };
}

export function useFeedTitle<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): DrawnTitle | undefined {
  const stored = feedEntryStoredTitle(entry);
  const drawn = useStoredTitle(stored ?? "");

  if (stored !== undefined) return drawn.words === "" ? undefined : drawn;
  const words = feedEntryTitle(entry);

  return words === undefined ? undefined : { words, drawn: words };
}
