import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  readLink,
} from "@repo/features/link-grammar";
import {
  type LinkedMessageKey,
  linkedMessageOf,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
} from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "@repo/ui";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useOpenLink } from "./use-open-link.js";

const PREVIEW_KEPT_MS = 60_000;

const QUOTE_REREAD = {
  EVERY_MS: 2_000,
  TIMES: 3,
} as const;

const MESSAGE_SOURCE_WORDS = {
  CHAT: (manager: string) => `Chat with ${manager}`,
  THREAD: (thread: string) => `Thread: ${thread}`,
  CHAT_WITH: "Chat with",
} as const;

export const LINKED_PREVIEW = {
  READING: "reading",
  SHOWN: "shown",
  REFUSED: "refused",
} as const;

type LinkedPreview =
  | { readonly state: typeof LINKED_PREVIEW.READING }
  | { readonly state: typeof LINKED_PREVIEW.REFUSED }
  | {
      readonly state: typeof LINKED_PREVIEW.SHOWN;
      readonly linked: LinkedMessageKey;
      readonly preview: MessagePreview;
    };

export interface MessageCardDrawing {
  readonly face: (agentId: string, preview: MessagePreview) => ReactNode;
  readonly chip: (href: string, label: string) => ReactNode;
  readonly words: (text: string) => ReactNode;
}

const REFUSED: LinkedPreview = { state: LINKED_PREVIEW.REFUSED };

const QuoteHolder = createContext<LinkedMessageKey | undefined>(undefined);

export function QuoteHolderOf({
  holder,
  children,
}: {
  holder: LinkedMessageKey;
  children: ReactNode;
}): ReactNode {
  return <QuoteHolder value={holder}>{children}</QuoteHolder>;
}

interface WithheldView {
  readonly withheld: readonly LinkedMessageKey[];
  readonly quoted: boolean;
}

const WithheldLinks = createContext<WithheldView | undefined>(undefined);

export function AsReadWithoutAccess({
  withheld,
  quoted,
  children,
}: {
  withheld: readonly LinkedMessageKey[];
  quoted: boolean;
  children: ReactNode;
}): ReactNode {
  return <WithheldLinks value={{ withheld, quoted }}>{children}</WithheldLinks>;
}

function isWithheld(view: WithheldView | undefined, linked: LinkedMessageKey | undefined): boolean {
  return (
    view !== undefined &&
    linked !== undefined &&
    view.withheld.some(
      (each) => each.agentId === linked.agentId && each.messageId === linked.messageId,
    )
  );
}

export function useChipPreviewWithheld(linked: LinkedMessageKey): boolean {
  return isWithheld(useContext(WithheldLinks), linked);
}

export function isMessageLink(target: string): boolean {
  return linkedMessageOf(target) !== undefined;
}

const NO_MESSAGE: LinkedMessageKey = { agentId: "", messageId: "" };

const messagePreviewQuery = (linked: LinkedMessageKey, holder: LinkedMessageKey | undefined) =>
  queryOptions({
    queryKey: [
      QUERY_ROOT.MESSAGE_PREVIEW,
      linked.agentId,
      linked.messageId,
      holder?.agentId,
      holder?.messageId,
    ],
    queryFn: () =>
      askAct(ACT_KIND.AGENTS_MESSAGE_PREVIEW, {
        agentId: linked.agentId,
        messageId: linked.messageId,
        ...(holder === undefined
          ? undefined
          : { holderAgentId: holder.agentId, holderMessageId: holder.messageId }),
      }),
    staleTime: PREVIEW_KEPT_MS,
    retry: false,
    refetchInterval: (query) =>
      holder !== undefined &&
      query.state.data !== undefined &&
      !("preview" in query.state.data) &&
      query.state.dataUpdateCount <= QUOTE_REREAD.TIMES
        ? QUOTE_REREAD.EVERY_MS
        : false,
  });

export function useMessagePreview(
  linked: LinkedMessageKey | undefined,
  enabled = true,
  holder: LinkedMessageKey | undefined = undefined,
): LinkedPreview {
  const active = enabled && linked !== undefined;

  const { data, isPending } = useQuery({
    ...messagePreviewQuery(linked ?? NO_MESSAGE, holder),
    enabled: active,
  });

  if (!active) return REFUSED;

  if (isPending) return { state: LINKED_PREVIEW.READING };

  return data !== undefined && "preview" in data
    ? { state: LINKED_PREVIEW.SHOWN, linked, preview: data.preview }
    : REFUSED;
}

function useLinkedPreview(target: string): LinkedPreview {
  const linked = linkedMessageOf(target);
  const view = useContext(WithheldLinks);
  const shown = view?.quoted === true || !isWithheld(view, linked);

  return useMessagePreview(linked, shown, useContext(QuoteHolder));
}

function sourceWords(preview: MessagePreview): string {
  return preview.sourceKind === MESSAGE_PREVIEW_SOURCE.THREAD
    ? MESSAGE_SOURCE_WORDS.THREAD(preview.sourceName)
    : MESSAGE_SOURCE_WORDS.CHAT(preview.sourceName);
}

function sourceLine(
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
      source={sourceLine(target, linked, preview, drawing.chip)}
      words={preview.text}
      onOpen={() => openLink(target)}
    >
      {drawing.words(preview.text)}
    </MessageQuoteCard>
  );
}
