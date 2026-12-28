import { signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  type OpenedMessageHit,
  openedMessageHits,
  searchHitsShown,
} from "@repo/features/message-search-model";
import {
  keptHitsAsked,
  type MessageSearchAsked,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { readFailed } from "@repo/features/read-failed";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollowsOf } from "../host/live-follow.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeld } from "../host/use-held.js";

const MESSAGE_SEARCH_PAUSE_MS = 250;

const NO_HITS: readonly OpenedMessageHit[] = [];

function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function sameAsked(first: MessageSearchAsked | undefined, second: MessageSearchAsked | undefined) {
  return (
    first?.query === second?.query &&
    first?.filters === second?.filters &&
    first?.sort === second?.sort &&
    first?.workspaceId === second?.workspaceId
  );
}

function useRestedAsked(asked: MessageSearchAsked | undefined): MessageSearchAsked | undefined {
  const [rested, setRested] = useState(asked);

  useEffect(() => {
    if (asked === undefined) return;
    const timer = setTimeout(() => setRested(asked), MESSAGE_SEARCH_PAUSE_MS);

    return () => clearTimeout(timer);
  }, [asked]);

  return asked === undefined ? undefined : rested;
}

export interface MessageSearchFound {
  readonly hits: readonly OpenedMessageHit[];
  readonly asked: boolean;
  readonly reading: boolean;
  readonly current: boolean;
  readonly unread: (() => void) | undefined;
}

export function useMessageSearch(
  typed: string,
  workspaceId: string | undefined,
  sort: MessageSearchSort,
  searched: boolean,
): MessageSearchFound {
  const acts = useHostActs();
  const account = useAppState(selectAccount);
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  const asked = useMemo(
    () =>
      workspaceId === undefined || !searched
        ? undefined
        : messageSearchAsked(typed, deviceZone(), sort, workspaceId),
    [typed, sort, workspaceId, searched],
  );

  const rested = useRestedAsked(asked);
  const asks = rested !== undefined && accountId !== undefined;

  const read = useQuery({
    queryKey: [
      "messageSearch",
      accountId,
      rested?.workspaceId,
      rested?.query,
      rested?.filters,
      rested?.sort,
    ],
    queryFn: async ({ signal }) => {
      const params = rested ?? { query: "" };
      const answer = await acts[ACT_KIND.AGENTS_MESSAGE_SEARCH](params);

      return "replaced" in answer && !signal.aborted
        ? acts[ACT_KIND.AGENTS_MESSAGE_SEARCH](params)
        : answer;
    },
    enabled: asks,
    placeholderData: (previous, previousQuery) =>
      previousQuery !== undefined &&
      previousQuery.queryKey[1] === accountId &&
      previousQuery.queryKey[2] === rested?.workspaceId
        ? previous
        : undefined,
    staleTime: 0,
  });

  const keptAsked = useMemo(() => keptHitsAsked(asked), [asked]);
  const keptKeys = useMemo(() => (keptAsked === undefined ? [] : [keptAsked]), [keptAsked]);
  useLiveFollowsOf(keptKeys, Object.is, (key) => acts[ACT_KIND.AGENTS_KEPT_HITS_FOLLOW](key));

  const kept = heldValue(
    useHeld(
      useCallback(
        (state: AppStateSnapshot) =>
          keptAsked === undefined
            ? undefined
            : state[LIVE_READ.KEPT_MESSAGE_HITS][keptAsked.workspaceId]?.[keptAsked.query],
        [keptAsked],
      ),
    ),
  );

  const answer = asks ? read.data : undefined;
  const replaced = answer !== undefined && "replaced" in answer && !read.isPlaceholderData;

  const failed = asks && (replaced || readFailed(read));

  const served =
    answer !== undefined && "hits" in answer && rested?.workspaceId === workspaceId
      ? answer.hits
      : undefined;

  const current = sameAsked(asked, rested) && !read.isPlaceholderData;
  const shown = asked === undefined ? undefined : searchHitsShown(served, current, kept);

  const hits = useMemo(() => (shown === undefined ? NO_HITS : openedMessageHits(shown)), [shown]);

  return {
    hits,
    asked: asked !== undefined,
    reading: asked !== undefined && (!sameAsked(asked, rested) || (asks && read.isFetching)),
    current,
    unread:
      failed && !read.isFetching
        ? () => {
            void read.refetch();
          }
        : undefined,
  };
}
