import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  type LinkedMessageKey,
  linkedMessageOf,
  type MessagePreview,
  messageLinksIn,
  privateLinksIn,
  type QuotePlace,
} from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActResult } from "@repo/host/contract";
import { type QueryClient, queryOptions, useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

const PREVIEW_KEPT_MS = 60_000;

const QUOTE_REREAD = {
  EVERY_MS: 2_000,
  TIMES: 3,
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

const REFUSED: LinkedPreview = { state: LINKED_PREVIEW.REFUSED };

export const QuoteHolder = createContext<LinkedMessageKey | undefined>(undefined);

export const FallbackQuoteHolder = createContext<LinkedMessageKey | undefined>(undefined);

interface WithheldView {
  readonly quotable: readonly LinkedMessageKey[];
  readonly withheld: readonly LinkedMessageKey[];
  readonly quoted: boolean;
}

const WithheldLinks = createContext<WithheldView | undefined>(undefined);

export function QuotesAsSent({
  text,
  place,
  quoted,
  children,
}: {
  text: string;
  place: QuotePlace;
  quoted: boolean;
  children: ReactNode;
}): ReactNode {
  const view = useMemo(
    () => ({
      quotable: messageLinksIn(text),
      withheld: privateLinksIn(text, place, Number.POSITIVE_INFINITY),
      quoted,
    }),
    [text, place, quoted],
  );

  return <WithheldLinks value={view}>{children}</WithheldLinks>;
}

function listed(keys: readonly LinkedMessageKey[], linked: LinkedMessageKey | undefined): boolean {
  return (
    linked !== undefined &&
    keys.some((each) => each.agentId === linked.agentId && each.messageId === linked.messageId)
  );
}

function keptQuote(view: WithheldView, linked: LinkedMessageKey | undefined): boolean {
  return view.quoted && listed(view.quotable, linked);
}

function cardDrawn(view: WithheldView | undefined, linked: LinkedMessageKey | undefined): boolean {
  if (view === undefined) return true;

  return (
    keptQuote(view, linked) || (listed(view.quotable, linked) && !listed(view.withheld, linked))
  );
}

export function useChipPreview(linked: LinkedMessageKey, enabled = true): LinkedPreview {
  const fallback = useContext(FallbackQuoteHolder);
  const holder = useContext(QuoteHolder) ?? fallback;
  const live = useMessagePreview(linked, enabled);

  const held = useMessagePreview(
    linked,
    enabled && holder !== undefined && live.state === LINKED_PREVIEW.REFUSED,
    holder,
  );

  return live.state === LINKED_PREVIEW.REFUSED ? held : live;
}

export function isMessageLink(target: string): boolean {
  return linkedMessageOf(target) !== undefined;
}

const NO_MESSAGE: LinkedMessageKey = { agentId: "", messageId: "" };

class PreviewUnanswered extends Error {}

type PreviewAnswer = PortActResult<typeof ACT_KIND.AGENTS_MESSAGE_PREVIEW>;

function answeredPreview(answer: PreviewAnswer): PreviewAnswer {
  if ("failure" in answer && answer.failure !== AGENT_CALL_FAILURE.NOT_FOUND) {
    throw new PreviewUnanswered(answer.failure, { cause: answer.cause });
  }

  return answer;
}

const messagePreviewQuery = (linked: LinkedMessageKey, holder: LinkedMessageKey | undefined) =>
  queryOptions({
    queryKey: [
      QUERY_ROOT.MESSAGE_PREVIEW,
      linked.agentId,
      linked.messageId,
      holder?.agentId,
      holder?.messageId,
    ],
    queryFn: async () =>
      answeredPreview(
        await askAct(ACT_KIND.AGENTS_MESSAGE_PREVIEW, {
          agentId: linked.agentId,
          messageId: linked.messageId,
          ...(holder === undefined
            ? undefined
            : { holderAgentId: holder.agentId, holderMessageId: holder.messageId }),
        }),
      ),
    staleTime: PREVIEW_KEPT_MS,
    retry: false,
    refetchInterval: (query) =>
      holder !== undefined &&
      query.state.data !== undefined &&
      !("preview" in query.state.data) &&
      query.state.dataUpdateCount + query.state.errorUpdateCount <= QUOTE_REREAD.TIMES
        ? QUOTE_REREAD.EVERY_MS
        : false,
  });

function useMessagePreview(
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

export function useLinkedPreview(target: string): LinkedPreview {
  const linked = linkedMessageOf(target);
  const shown = cardDrawn(useContext(WithheldLinks), linked);
  const fallback = useContext(FallbackQuoteHolder);
  const read = useMessagePreview(linked, shown, useContext(QuoteHolder));

  const kept = useMessagePreview(
    linked,
    shown && fallback !== undefined && read.state === LINKED_PREVIEW.REFUSED,
    fallback,
  );

  return read.state === LINKED_PREVIEW.REFUSED ? kept : read;
}

export interface LinksByReach<Link> {
  readonly readable: readonly Link[];
  readonly unreadable: readonly Link[];
}

export async function splitByReach<Link extends { readonly linked: LinkedMessageKey }>(
  client: QueryClient,
  links: readonly Link[],
): Promise<LinksByReach<Link>> {
  const read = await Promise.all(
    links.map((link) =>
      client.fetchQuery({ ...messagePreviewQuery(link.linked, undefined), staleTime: 0 }).then(
        (answer) =>
          "preview" in answer && (answer.copyable ?? answer.preview.authorAgentId === undefined),
        () => true,
      ),
    ),
  );

  return {
    readable: links.filter((_, index) => read[index] === true),
    unreadable: links.filter((_, index) => read[index] === false),
  };
}
