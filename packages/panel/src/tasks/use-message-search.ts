import { readerZone } from "@repo/features/date-mention";
import type { MessageSearchHit } from "@repo/features/message-search-live";
import { searchHitsShown } from "@repo/features/message-search-model";
import {
  keptHitsAsked,
  type MessageSearchAsked,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { readFailed } from "@repo/features/read-failed";
import { TASK_SEARCH_PAUSE_MILLIS } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";
import { keptMessageHitsQuery, useHeld } from "../live-reads.js";
import { QUERY_ROOT } from "../query-keys.js";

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

  const read = useQuery({
    queryKey: [
      QUERY_ROOT.MESSAGE_SEARCH,
      settled?.workspaceId ?? null,
      settled?.query ?? null,
      settled?.filters ?? null,
      settled?.sort ?? null,
    ],
    queryFn: () => askAct(ACT_KIND.AGENTS_MESSAGE_SEARCH, settled ?? { query: "" }),
    enabled: settled !== undefined,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (settled?.workspaceId ?? null)
        ? keepPreviousData(previous)
        : undefined,
    retry: false,
  });

  const kept = heldValue(useHeld(keptMessageHitsQuery(keptHitsAsked(wanted))));

  const onRetry = () => void read.refetch();

  if (wanted === undefined) return { hits: NO_HITS, reading: false, failed: false, onRetry };

  const answer = settled?.workspaceId === workspaceId ? read.data : undefined;
  const busy = waiting || read.isFetching;
  const failed = readFailed({ isError: read.isError, data: answer });

  const served = answer !== undefined && "hits" in answer ? answer.hits : undefined;

  return {
    hits: searchHitsShown(served, !waiting && !read.isPlaceholderData, kept) ?? NO_HITS,
    reading: busy,
    failed: !busy && failed,
    onRetry,
  };
}
