import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  readLink,
} from "@repo/features/link-grammar";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  previewPictureFiles,
} from "@repo/features/message-preview-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "@repo/ui";
import { isUuid } from "@repo/wire";
import type { ReactNode } from "react";
import { WorkspaceRef } from "../desktop/workspace-ref.js";
import { Time } from "../time.js";
import { useCardMessageWords } from "./chip-cards-place.js";
import { LinkDirectory, useElsewhere } from "./link-workspace.js";
import { LINKED_PREVIEW, useLinkedPreview } from "./message-preview-read.js";
import { useOpenLink } from "./use-open-link.js";

const MESSAGE_SOURCE_WORDS = {
  CHAT: (manager: string) => `Chat with ${manager}`,
  THREAD: (thread: string) => `Thread: ${thread}`,
  CHAT_WITH: "Chat with",
  WITHIN: "›",
} as const;

export interface QuoteAuthor {
  readonly face: ReactNode;
  readonly open: (() => void) | undefined;
}

export interface MessageCardDrawing {
  readonly face: (agentId: string, preview: MessagePreview) => ReactNode;
  readonly useAuthor: (preview: MessagePreview | undefined) => QuoteAuthor;
  readonly chip: (href: string, label: string) => ReactNode;
  readonly words: (text: string) => ReactNode;
  readonly inside: (words: ReactNode) => ReactNode;
}

function sourceWords(preview: MessagePreview): string {
  return preview.sourceKind === MESSAGE_PREVIEW_SOURCE.THREAD
    ? MESSAGE_SOURCE_WORDS.THREAD(preview.sourceName)
    : MESSAGE_SOURCE_WORDS.CHAT(preview.sourceName);
}

function placeLine(
  target: string,
  linked: LinkedMessageKey,
  preview: MessagePreview,
  chip: MessageCardDrawing["chip"],
): ReactNode {
  const workspace = readLink(target)?.workspace;
  const { agentName } = preview;

  if (workspace === undefined || agentName === undefined) return sourceWords(preview);
  const chipOf = (place: LinkDestination, label: string) => chip(linkOf(place, workspace), label);

  if (preview.sourceKind !== MESSAGE_PREVIEW_SOURCE.THREAD) {
    return (
      <>
        {MESSAGE_SOURCE_WORDS.CHAT_WITH}
        {chipOf({ kind: LINK_DESTINATION.AGENT, agentId: linked.agentId }, agentName)}
      </>
    );
  }

  return preview.itemId === undefined
    ? sourceWords(preview)
    : chipOf(
        { kind: LINK_DESTINATION.INBOX_ITEM, agentId: linked.agentId, itemId: preview.itemId },
        preview.sourceName,
      );
}

function originalLink(target: string, linked: LinkedMessageKey, preview: MessagePreview): string {
  const workspace = readLink(target)?.workspace;
  const { itemId } = preview;

  if (workspace === undefined || itemId === undefined || !isUuid(linked.messageId)) return target;

  return linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId, ...linked }, workspace);
}

type Elsewhere = ReturnType<typeof useElsewhere>;

function sourceLine(
  target: string,
  linked: LinkedMessageKey,
  preview: MessagePreview,
  chip: MessageCardDrawing["chip"],
  elsewhere: Elsewhere,
): ReactNode {
  const place = placeLine(target, linked, preview, chip);

  if (elsewhere === undefined) return place;

  return (
    <>
      <WorkspaceRef workspace={elsewhere} />
      <span aria-hidden="true">{MESSAGE_SOURCE_WORDS.WITHIN}</span>
      {place}
    </>
  );
}

function LinkedQuote({
  target,
  drawing,
  fallback,
  elsewhere,
}: {
  target: string;
  drawing: MessageCardDrawing;
  fallback: ReactNode;
  elsewhere: Elsewhere;
}): ReactNode {
  const openLink = useOpenLink();
  const drawPictured = useCardMessageWords();
  const read = useLinkedPreview(target);
  const author = drawing.useAuthor(read.state === LINKED_PREVIEW.SHOWN ? read.preview : undefined);

  if (read.state === LINKED_PREVIEW.READING) return <MessageQuoteCardSkeleton />;

  if (read.state === LINKED_PREVIEW.REFUSED) return fallback;
  const { linked, preview } = read;
  const files = previewPictureFiles(preview);

  return (
    <MessageQuoteCard
      face={author.face ?? drawing.face(preview.authorAgentId ?? linked.agentId, preview)}
      name={preview.authorName}
      time={<Time at={preview.at} look={TIME_LOOK.DAY} />}
      source={sourceLine(target, linked, preview, drawing.chip, elsewhere)}
      words={preview.text}
      onOpen={() => openLink(originalLink(target, linked, preview))}
      onAuthor={author.open}
    >
      {files.length === 0 || drawPictured === undefined
        ? drawing.words(preview.text)
        : drawing.inside(
            drawPictured({
              agentId: linked.agentId,
              itemId: preview.itemId,
              text: preview.text,
              typed: true,
              files,
            }),
          )}
    </MessageQuoteCard>
  );
}

export function MessageLinkCard({
  target,
  drawing,
  fallback,
}: {
  target: string;
  drawing: MessageCardDrawing;
  fallback: ReactNode;
}): ReactNode {
  const workspace = readLink(target)?.workspace;
  const elsewhere = useElsewhere(workspace);

  return (
    <LinkDirectory workspace={workspace}>
      <LinkedQuote target={target} drawing={drawing} fallback={fallback} elsewhere={elsewhere} />
    </LinkDirectory>
  );
}
