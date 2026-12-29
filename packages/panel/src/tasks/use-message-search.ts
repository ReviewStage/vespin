import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { readerZone } from "@repo/features/date-mention";
import { keptFirst } from "@repo/features/kept-first";
import type { MessageSearchActAnswer, MessageSearchHit } from "@repo/features/message-search-live";
import {
  type MessageSearchAsked,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { readFailed } from "@repo/features/read-failed";
import { TASK_SEARCH_PAUSE_MILLIS } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import {
  keepPreviousData,
  experimental_streamedQuery as streamedQuery,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

const UNANSWERED: MessageSearchActAnswer = { failure: AGENT_CALL_FAILURE.UNANSWERED };

export interface MessageSearchRead {
  readonly hits: readonly MessageSearchHit[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

const NO_HITS: readonly MessageSearchHit[] = [];

function sameAsk(first: MessageSearchAsked | undefined, second: MessageSearchAsked | undefined) {
  return (
    first?.workspaceId === second?.workspaceId &&
    first?.query === second?.query &&
    first?.filters === second?.filters &&
    first?.sort === second?.sort
  );
}

export function useMessageSearch(
  typed: string,
  workspaceId: string | undefined,
  asked: boolean,
  order?: MessageSearchSort,
): MessageSearchRead {
  const wanted =
    asked && workspaceId !== undefined
      ? messageSearchAsked(typed, readerZone(), order, workspaceId)
      : undefined;

  const [settled, setSettled] = useState<MessageSearchAsked | undefined>(wanted);
  const waiting = wanted !== undefined && !sameAsk(wanted, settled);
  const query = wanted?.query;
  const filters = wanted?.filters;
  const sort = wanted?.sort;

  useEffect(() => {
    if (!waiting || query === undefined) return;

    const next: MessageSearchAsked = {
      query,
      ...(filters === undefined ? undefined : { filters }),
      ...(sort === undefined ? undefined : { sort }),
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    };

    const pause = setTimeout(() => setSettled(next), TASK_SEARCH_PAUSE_MILLIS);

    return () => clearTimeout(pause);
  }, [waiting, workspaceId, query, filters, sort]);

  const read = useQuery<MessageSearchActAnswer>({
    queryKey: [
      QUERY_ROOT.MESSAGE_SEARCH,
      settled?.workspaceId ?? null,
      settled?.query ?? null,
      settled?.filters ?? null,
      settled?.sort ?? null,
    ],
    queryFn: streamedQuery({
      streamFn: () => {
        const params = settled ?? { query: "" };

        return keptFirst({
          kept: () => askAct(ACT_KIND.AGENTS_MESSAGE_SEARCH, { ...params, kept: true }),
          served: () => askAct(ACT_KIND.AGENTS_MESSAGE_SEARCH, params),
        });
      },
      refetchMode: "replace",
      reducer: (_held, answer) => answer,
      initialValue: UNANSWERED,
    }),
    enabled: settled !== undefined,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (settled?.workspaceId ?? null)
        ? keepPreviousData(previous)
        : undefined,
    retry: false,
  });

  const onRetry = () => void read.refetch();

  if (wanted === undefined) return { hits: NO_HITS, reading: false, failed: false, onRetry };

  const answer = settled?.workspaceId === workspaceId ? read.data : undefined;
  const busy = waiting || read.isFetching;
  const failed = readFailed({ isError: read.isError, data: answer });

  return {
    hits: answer !== undefined && "hits" in answer ? answer.hits : NO_HITS,
    reading: busy,
    failed: !busy && failed,
    onRetry,
  };
}
