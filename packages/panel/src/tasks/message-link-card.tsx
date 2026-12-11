import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  readLink,
} from "@repo/features/link-grammar";
import type { MessagePreview } from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "@repo/ui";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useOpenLink } from "./use-open-link.js";

const PREVIEW_KEPT_MS = 60_000;

export const LINKED_PREVIEW = {
  READING: "reading",
  SHOWN: "shown",
  REFUSED: "refused",
} as const;

interface LinkedMessage {
  readonly workspace: string;
  readonly agentId: string;
  readonly messageId: string;
}

type LinkedPreview =
  | { readonly state: typeof LINKED_PREVIEW.READING }
  | { readonly state: typeof LINKED_PREVIEW.REFUSED }
  | {
      readonly state: typeof LINKED_PREVIEW.SHOWN;
      readonly linked: LinkedMessage;
      readonly preview: MessagePreview;
    };

export interface MessageCardDrawing {
  readonly face: (agentId: string, preview: MessagePreview) => ReactNode;
  readonly source: (href: string, name: string) => ReactNode;
  readonly words: (text: string) => ReactNode;
}

const REFUSED: LinkedPreview = { state: LINKED_PREVIEW.REFUSED };

function linkedMessageOf(target: string): LinkedMessage | undefined {
  const read = readLink(target);
  const place = read?.place;

  return read !== undefined &&
    place?.kind === LINK_DESTINATION.MESSAGE &&
    place.taskId === undefined
    ? { workspace: read.workspace, agentId: place.agentId, messageId: place.messageId }
    : undefined;
}

export function isMessageLink(target: string): boolean {
  return linkedMessageOf(target) !== undefined;
}

const NO_MESSAGE: LinkedMessage = { workspace: "", agentId: "", messageId: "" };

const messagePreviewQuery = (linked: LinkedMessage) =>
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

export function useLinkedPreview(target: string): LinkedPreview {
  const linked = linkedMessageOf(target);

  const { data, isPending } = useQuery({
    ...messagePreviewQuery(linked ?? NO_MESSAGE),
    enabled: linked !== undefined,
  });

  if (linked === undefined) return REFUSED;

  if (isPending) return { state: LINKED_PREVIEW.READING };

  return data !== undefined && "preview" in data
    ? { state: LINKED_PREVIEW.SHOWN, linked, preview: data.preview }
    : REFUSED;
}

function sourcePlace(linked: LinkedMessage, preview: MessagePreview): LinkDestination {
  return preview.sourceId === undefined
    ? { kind: LINK_DESTINATION.AGENT, agentId: linked.agentId }
    : { kind: LINK_DESTINATION.INBOX_ITEM, agentId: linked.agentId, itemId: preview.sourceId };
}

export function MessageLinkCard({
  target,
  drawing,
  refused,
}: {
  target: string;
  drawing: MessageCardDrawing;
  refused: ReactNode;
}): ReactNode {
  const openLink = useOpenLink();
  const read = useLinkedPreview(target);

  if (read.state === LINKED_PREVIEW.READING) return <MessageQuoteCardSkeleton />;

  if (read.state === LINKED_PREVIEW.REFUSED) return refused;
  const { linked, preview } = read;
  const source = linkOf(sourcePlace(linked, preview), linked.workspace);

  return (
    <MessageQuoteCard
      face={drawing.face(linked.agentId, preview)}
      name={preview.authorName}
      at={preview.at}
      source={drawing.source(source, preview.sourceName)}
      words={preview.text}
      onOpen={() => openLink(target)}
    >
      {drawing.words(preview.text)}
    </MessageQuoteCard>
  );
}
