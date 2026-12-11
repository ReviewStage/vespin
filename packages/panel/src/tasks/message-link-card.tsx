import { LINK_DESTINATION, readLink } from "@repo/features/link-grammar";
import { MESSAGE_PREVIEW_SOURCE, type MessagePreview } from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "@repo/ui";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useOpenLink } from "./use-open-link.js";

const PREVIEW_KEPT_MS = 60_000;

const MESSAGE_SOURCE_WORDS = {
  CHAT: (manager: string) => `Chat with ${manager}`,
  THREAD: (thread: string) => `Thread: ${thread}`,
} as const;

export const LINKED_PREVIEW = {
  READING: "reading",
  SHOWN: "shown",
  REFUSED: "refused",
} as const;

export interface LinkedMessage {
  readonly agentId: string;
  readonly messageId: string;
}

export type LinkedPreview =
  | { readonly state: typeof LINKED_PREVIEW.READING }
  | { readonly state: typeof LINKED_PREVIEW.REFUSED }
  | {
      readonly state: typeof LINKED_PREVIEW.SHOWN;
      readonly linked: LinkedMessage;
      readonly preview: MessagePreview;
    };

export interface MessageCardDrawing {
  readonly face: (agentId: string, preview: MessagePreview) => ReactNode;
  readonly words: (text: string) => ReactNode;
}

const REFUSED: LinkedPreview = { state: LINKED_PREVIEW.REFUSED };

function linkedMessageOf(target: string): LinkedMessage | undefined {
  const read = readLink(target);
  const place = read?.place;

  return read !== undefined &&
    place?.kind === LINK_DESTINATION.MESSAGE &&
    place.taskId === undefined
    ? { agentId: place.agentId, messageId: place.messageId }
    : undefined;
}

export function isMessageLink(target: string): boolean {
  return linkedMessageOf(target) !== undefined;
}

const NO_MESSAGE: LinkedMessage = { agentId: "", messageId: "" };

export const messagePreviewQuery = (linked: LinkedMessage) =>
  queryOptions({
    queryKey: [QUERY_ROOT.MESSAGE_PREVIEW, linked.agentId, linked.messageId],
    queryFn: () =>
      askAct(ACT_KIND.AGENTS_MESSAGE_PREVIEW, {
        agentId: linked.agentId,
        messageId: linked.messageId,
      }),
    staleTime: PREVIEW_KEPT_MS,
    retry: false,
  });

export function useMessagePreview(
  linked: LinkedMessage | undefined,
  enabled = true,
): LinkedPreview {
  const active = enabled && linked !== undefined;

  const { data, isPending } = useQuery({
    ...messagePreviewQuery(linked ?? NO_MESSAGE),
    enabled: active,
  });

  if (!active) return REFUSED;

  if (isPending) return { state: LINKED_PREVIEW.READING };

  return data !== undefined && "preview" in data
    ? { state: LINKED_PREVIEW.SHOWN, linked, preview: data.preview }
    : REFUSED;
}

function useLinkedPreview(target: string): LinkedPreview {
  return useMessagePreview(linkedMessageOf(target));
}

function sourceLine(preview: MessagePreview): string {
  return preview.sourceKind === MESSAGE_PREVIEW_SOURCE.THREAD
    ? MESSAGE_SOURCE_WORDS.THREAD(preview.sourceName)
    : MESSAGE_SOURCE_WORDS.CHAT(preview.sourceName);
}

export function MessageLinkCard({
  target,
  drawing,
}: {
  target: string;
  drawing: MessageCardDrawing;
}): ReactNode {
  const openLink = useOpenLink();
  const read = useLinkedPreview(target);

  if (read.state === LINKED_PREVIEW.READING) return <MessageQuoteCardSkeleton />;

  if (read.state === LINKED_PREVIEW.REFUSED) return null;
  const { linked, preview } = read;

  return (
    <MessageQuoteCard
      face={drawing.face(linked.agentId, preview)}
      name={preview.authorName}
      at={preview.at}
      source={sourceLine(preview)}
      words={preview.text}
      onOpen={() => openLink(target)}
    >
      {drawing.words(preview.text)}
    </MessageQuoteCard>
  );
}
