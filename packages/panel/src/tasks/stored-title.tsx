import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  type FeedAgent,
  type FeedEntry,
  feedEntryStartTitle,
  feedEntryStoredTitle,
  feedEntryTitle,
} from "@repo/features/inbox-feed-model";
import { START_TITLE_PIECE, type StartTitlePiece } from "@repo/features/inbox-wire";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
import { LINK_PIECE, type LinkPiece } from "@repo/features/mention-link";
import { namedPlainLinks, type PlainLinkNames } from "@repo/features/place-chip-model";
import { storedTitle, storedTitlePieces } from "@repo/features/plain-words";
import { PICTURE_STATE, pictureStateOf } from "@repo/ui/picture-read";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode } from "react";
import { pictureQuery } from "../picture-query.js";
import { useAgentPictureDoor } from "./agent-pictures.js";
import { chatFileChips } from "./chat-file-chips.js";
import { WordFileChip } from "./file-chips.js";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { QuoteHolder } from "./message-preview-read.js";
import { useMentionDoors } from "./task-mentions-context.js";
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

function StartFileChip({
  root,
  name,
  file,
  mediaType,
}: {
  root: ManagerThreadMessage;
  name: string;
  file: string;
  mediaType: string | undefined;
}): ReactNode {
  const kept = chatFileChips(root).find((each) => each.name === file);
  const door = useAgentPictureDoor(root.agentId);
  const pictureId = kept?.mediaType.startsWith("image/") === true ? kept.pictureId : undefined;

  const read = pictureStateOf(
    useQuery(
      pictureQuery(door.owner, pictureId ?? "", pictureId === undefined ? undefined : door.read),
    ).data,
  );

  const url = read.kind === PICTURE_STATE.READY ? read.url : (kept?.url ?? "");
  const type = kept?.mediaType ?? mediaType;

  return (
    <ReplayPrivate>
      <WordFileChip
        name={name}
        file={type === undefined ? undefined : { name, mediaType: type, url }}
      />
    </ReplayPrivate>
  );
}

function startPieceDrawn(
  piece: StartTitlePiece,
  root: ManagerThreadMessage,
  doors: MentionDoors,
  links: PlainLinkNames,
): ReactNode {
  if (piece.kind !== START_TITLE_PIECE.FILE) return pieceDrawn(piece, doors, links);

  return (
    <StartFileChip root={root} name={piece.name} file={piece.file} mediaType={piece.mediaType} />
  );
}

function rootTitleDrawn(
  pieces: readonly StartTitlePiece[],
  root: ManagerThreadMessage,
  doors: MentionDoors,
  links: PlainLinkNames,
): ReactNode {
  return (
    <QuoteHolder value={{ agentId: root.agentId, messageId: root.id }}>
      {pieces.map((piece, at) => (
        <Fragment key={at}>{startPieceDrawn(piece, root, doors, links)}</Fragment>
      ))}
    </QuoteHolder>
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
      started === undefined || entry.kind !== FEED_ENTRY.MANAGER_THREAD
        ? words
        : rootTitleDrawn(started, entry.thread.root, doors, links),
  };
}
