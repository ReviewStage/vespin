import { signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { keptFirst } from "@repo/features/kept-first";
import type { MessageSearchActAnswer } from "@repo/features/message-search-live";
import { type OpenedMessageHit, openedMessageHits } from "@repo/features/message-search-model";
import {
  type MessageSearchAsked,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { readFailed } from "@repo/features/read-failed";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { experimental_streamedQuery as streamedQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";

const UNANSWERED: MessageSearchActAnswer = { failure: AGENT_CALL_FAILURE.UNANSWERED };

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

  const read = useQuery<MessageSearchActAnswer>({
    queryKey: [
      "messageSearch",
      accountId,
      rested?.workspaceId,
      rested?.query,
      rested?.filters,
      rested?.sort,
    ],
    queryFn: streamedQuery({
      streamFn: ({ signal }) => {
        const params = rested ?? { query: "" };

        return keptFirst({
          kept: () => acts[ACT_KIND.AGENTS_MESSAGE_SEARCH]({ ...params, kept: true }),
          served: async () => {
            const answer = await acts[ACT_KIND.AGENTS_MESSAGE_SEARCH](params);

            return "replaced" in answer && !signal.aborted
              ? acts[ACT_KIND.AGENTS_MESSAGE_SEARCH](params)
              : answer;
          },
        });
      },
      refetchMode: "replace",
      reducer: (_held, answer) => answer,
      initialValue: UNANSWERED,
    }),
    enabled: asks,
    placeholderData: (previous, previousQuery) =>
      previousQuery !== undefined &&
      previousQuery.queryKey[1] === accountId &&
      previousQuery.queryKey[2] === rested?.workspaceId
        ? previous
        : undefined,
    staleTime: 0,
    retry: false,
  });

  const answer = asks ? read.data : undefined;
  const replaced = answer !== undefined && "replaced" in answer && !read.isPlaceholderData;

  const failed = asks && (replaced || readFailed(read));

  const hits = useMemo(
    () => (answer !== undefined && "hits" in answer ? openedMessageHits(answer.hits) : NO_HITS),
    [answer],
  );

  return {
    hits: asked === undefined || rested?.workspaceId !== workspaceId ? NO_HITS : hits,
    asked: asked !== undefined,
    reading: asked !== undefined && (!sameAsked(asked, rested) || (asks && read.isFetching)),
    current: sameAsked(asked, rested) && !read.isPlaceholderData,
    unread:
      failed && !read.isFetching
        ? () => {
            void read.refetch();
          }
        : undefined,
  };
}
