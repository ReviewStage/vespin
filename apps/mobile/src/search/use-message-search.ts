import { signedInAccountId } from "@repo/credentials/snapshot";
import { type OpenedMessageHit, openedMessageHits } from "@repo/features/message-search-model";
import {
  type MessageSearchAsked,
  type MessageSearchSort,
  messageSearchAsked,
} from "@repo/features/message-search-query";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount } from "@repo/host/app-state-reads";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";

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
): MessageSearchFound {
  const acts = useHostActs();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  const asked = useMemo(
    () =>
      workspaceId === undefined
        ? undefined
        : messageSearchAsked(typed, deviceZone(), sort, workspaceId),
    [typed, sort, workspaceId],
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
    queryFn: () => acts[ACT_KIND.AGENTS_MESSAGE_SEARCH](rested ?? { query: "" }),
    enabled: asks,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  const answer = asks ? read.data : undefined;
  const failed = asks && (read.isError || (answer !== undefined && "failure" in answer));
  const replaced = answer !== undefined && "replaced" in answer;

  const hits = useMemo(
    () => (answer !== undefined && "hits" in answer ? openedMessageHits(answer.hits) : NO_HITS),
    [answer],
  );

  return {
    hits: asked === undefined ? NO_HITS : hits,
    asked: asked !== undefined,
    reading:
      asked !== undefined && (!sameAsked(asked, rested) || replaced || (asks && read.isFetching)),
    current: sameAsked(asked, rested) && !read.isPlaceholderData,
    unread:
      failed && !read.isFetching
        ? () => {
            void read.refetch();
          }
        : undefined,
  };
}
