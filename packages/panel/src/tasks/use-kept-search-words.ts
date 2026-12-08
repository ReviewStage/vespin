import { inboxKeptSearchWordsOf, inboxSearchWordsOf } from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_QUERY_MAX_CHARS } from "@repo/features/inbox-live";
import {
  type AgentInboxKeptWordsAnswer,
  INBOX_KEPT_WORDS_MOST_TOKENS,
} from "@repo/features/inbox-service-search";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { searchTokens } from "@repo/features/search-tokens";
import { ACT_KIND } from "@repo/host/acts";
import type { AppState } from "@repo/host/app-state";
import { POOL_KIND } from "@repo/host/pool-rows";
import {
  keepPreviousData,
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { appStateQuery } from "../use-app-state.js";
import { selectInboxStored } from "./use-inbox-items.js";

export type KeptSearchWords = ReadonlyMap<string, readonly string[]>;

const NONE_SAID: KeptSearchWords = new Map();

const NO_TOKENS: readonly string[] = [];

function selectKeptThreads(state: AppState) {
  return state[LIVE_READ.POOL_ROWS][POOL_KIND.INBOX_THREAD];
}

function saidOf(answer: AgentInboxKeptWordsAnswer): KeptSearchWords {
  return "failure" in answer
    ? NONE_SAID
    : new Map(answer.threads.map(({ threadId, said }) => [threadId, said]));
}

function keptWordsQueryOptions(tokens: readonly string[]) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INBOX_KEPT_WORDS, tokens],
    queryFn:
      tokens.length === 0
        ? skipToken
        : () => askAct(ACT_KIND.AGENTS_INBOX_KEPT_WORDS, { tokens: [...tokens] }),
    select: saidOf,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function searchWordsOf(
  kept: KeptSearchWords | undefined,
  itemOf: (itemId: string) => InboxItem | undefined,
): ReturnType<typeof inboxSearchWordsOf> {
  if (kept === undefined) return inboxSearchWordsOf(itemOf);

  return inboxKeptSearchWordsOf(kept, (itemId) => {
    const item = itemOf(itemId);

    return item?.thread === undefined ? undefined : item;
  });
}

export function useKeptSearchWords(query: string, asked: boolean): KeptSearchWords | undefined {
  const { data: stored } = useQuery({ ...appStateQuery, select: selectInboxStored });
  const lean = stored === true;

  const tokens = useMemo(
    () =>
      lean && asked
        ? searchTokens(query)
            .slice(0, INBOX_KEPT_WORDS_MOST_TOKENS)
            .map((token) => token.slice(0, INBOX_SEARCH_QUERY_MAX_CHARS))
        : NO_TOKENS,
    [lean, asked, query],
  );

  const { data } = useQuery(keptWordsQueryOptions(tokens));
  const { data: keptThreads } = useQuery({ ...appStateQuery, select: selectKeptThreads });
  const client = useQueryClient();
  const heard = useRef(keptThreads);

  useEffect(() => {
    if (heard.current === keptThreads) return;
    heard.current = keptThreads;

    if (lean) void client.invalidateQueries({ queryKey: [QUERY_ROOT.INBOX_KEPT_WORDS] });
  }, [client, keptThreads, lean]);

  if (!lean) return undefined;

  return tokens.length === 0 ? NONE_SAID : (data ?? NONE_SAID);
}
