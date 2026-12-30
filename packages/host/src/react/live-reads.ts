import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppHostRead, AppHostReads, AppStateSnapshot } from "../app-state.js";
import type { ActPortClient, PortActKind } from "../contract/index.js";
import type { OpenedStream } from "../follow-stream.js";
import { type HeldRead, heldRead } from "../held-read.js";
import type { KeptFollow } from "../kept-now.js";
import { useHostActs, useHostData } from "./host-data.js";
import {
  heldAt,
  type LiveReadName,
  type LiveReadQuery,
  type RetriedFollow,
} from "./live-read-query.js";
import { useAccountKey, useAppState } from "./use-app-state.js";

function openFollow(acts: ActPortClient, follow: KeptFollow): Promise<OpenedStream<unknown>> {
  // SAFETY: a follow is opened with its own key, by `KeptFollow`'s mapping.
  const open = acts[follow.kind] as (key: KeptFollow["key"]) => Promise<OpenedStream<unknown>>;

  return open(follow.key);
}

function askRetry(acts: ActPortClient, retry: PortActKind, key: KeptFollow["key"]): Promise<void> {
  // SAFETY: a follow's Try again takes the follow's own key, by `LiveRetryKind`.
  const ask = acts[retry] as (key: KeptFollow["key"]) => Promise<void>;

  return ask(key);
}

function useSameQuery<Query extends { readonly key: string }>(query: Query): Query {
  const [held, hold] = useState(query);
  const same = held.key === query.key;

  if (!same) hold(query);

  return same ? held : query;
}

interface Seed<Read extends LiveReadName> {
  readonly query: LiveReadQuery<Read>;
  readonly accountKey: string | undefined;
  readonly kept: AppHostRead<AppHostReads[Read]> | undefined;
}

function useKeptFirst<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
  accountKey: string | undefined,
): AppHostRead<AppHostReads[Read]> | undefined {
  const { appState, keptNow } = useHostData();
  const live = useAppState(useCallback((state: AppStateSnapshot) => heldAt(state, query), [query]));

  const seedOf = (): Seed<Read> => {
    const state = appState.now();
    const follow = query.asked?.follow;

    return {
      query,
      accountKey,
      kept:
        live !== undefined || state === undefined || follow === undefined || keptNow === undefined
          ? undefined
          : heldAt(keptNow(state, [follow]), query),
    };
  };

  const [held, hold] = useState(seedOf);
  let seed = held;

  if (held.query !== query || held.accountKey !== accountKey) seed = seedOf();
  else if (live !== undefined && held.kept !== undefined)
    seed = { query, accountKey, kept: undefined };

  if (seed !== held) hold(seed);

  return live ?? seed.kept;
}

export function useHeld<Read extends LiveReadName>(
  asked: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  const { acts, holdFollow } = useHostData();
  const query = useSameQuery(asked);
  const accountKey = useAccountKey();
  const data = useKeptFirst(query, accountKey);

  useEffect(() => {
    const follow = query.asked?.follow;

    if (follow === undefined) return undefined;

    return holdFollow(JSON.stringify([accountKey, query.key]), () => openFollow(acts, follow));
  }, [acts, holdFollow, query, accountKey]);

  return useMemo(() => heldRead(data), [data]);
}

export interface LiveReadHeld<Rows> {
  readonly held: HeldRead<Rows>;
  readonly retry: () => Promise<void>;
  readonly retrying: boolean;
}

export function useLiveRead<Read extends LiveReadName>(
  asked: LiveReadQuery<Read, RetriedFollow<Read>>,
): LiveReadHeld<AppHostReads[Read]> {
  const acts = useHostActs();
  const query = useSameQuery(asked);
  const held = useHeld<Read>(query);

  const { mutateAsync, isPending: retrying } = useMutation({
    mutationKey: ["live-read-retry", query.key],
    mutationFn: async (follow: RetriedFollow<Read>) => askRetry(acts, follow.retry, follow.key),
  });

  const retry = useCallback(async () => {
    const follow = query.asked?.follow;

    if (follow !== undefined) await mutateAsync(follow).catch(() => undefined);
  }, [mutateAsync, query]);

  return { held, retry, retrying };
}
