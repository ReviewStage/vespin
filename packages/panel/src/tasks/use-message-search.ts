import { readerZone } from "@repo/features/date-mention";
import type { MessageSearchHit } from "@repo/features/message-search-live";
import { type MessageSearchAsked, messageSearchAsked } from "@repo/features/message-search-query";
import { TASK_SEARCH_PAUSE_MILLIS } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

export interface MessageSearchRead {
  readonly hits: readonly MessageSearchHit[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

const NO_HITS: readonly MessageSearchHit[] = [];

interface AskedIn extends MessageSearchAsked {
  readonly workspaceId: string;
}

function sameAsk(first: AskedIn | undefined, second: AskedIn | undefined): boolean {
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
): MessageSearchRead {
  const params =
    asked && workspaceId !== undefined ? messageSearchAsked(typed, readerZone()) : undefined;

  const wanted =
    params === undefined || workspaceId === undefined ? undefined : { ...params, workspaceId };

  const [settled, setSettled] = useState<AskedIn | undefined>(undefined);
  const waiting = wanted !== undefined && !sameAsk(wanted, settled);
  const query = wanted?.query;
  const filters = wanted?.filters;
  const sort = wanted?.sort;

  useEffect(() => {
    if (!waiting || workspaceId === undefined || query === undefined) return;

    const next: AskedIn = {
      query,
      workspaceId,
      ...(filters === undefined ? undefined : { filters }),
      ...(sort === undefined ? undefined : { sort }),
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
    queryFn: () => askAct(ACT_KIND.MESSAGE_SEARCH, settled ?? { query: "", workspaceId: "" }),
    enabled: settled !== undefined,
    placeholderData: keepPreviousData,
    retry: false,
  });

  if (wanted === undefined)
    return { hits: NO_HITS, reading: false, failed: false, onRetry: () => void read.refetch() };

  const answer = read.data;
  const failed = read.isError || (answer !== undefined && "failure" in answer);
  const hits = answer !== undefined && "hits" in answer ? answer.hits : NO_HITS;

  return {
    hits,
    reading: waiting || read.isFetching,
    failed: !waiting && !read.isFetching && failed,
    onRetry: () => void read.refetch(),
  };
}
