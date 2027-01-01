import { LIVE_READ } from "@repo/features/live-wire";
import { hashKey, QueryObserver, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppHostRead, AppHostReads, AppStateSnapshot } from "../app-state.js";
import { shareAppState } from "../app-state-reads.js";
import type { ActPortClient, PortActKind } from "../contract/index.js";
import type { OpenedStream } from "../follow-stream.js";
import { type HeldRead, heldRead } from "../held-read.js";
import type { KeptFollow } from "../kept-now.js";
import type { LiveReadName, RetriedFollow } from "../read-transport.js";
import { useHostActs, useHostData } from "./host-data.js";
import { heldAt, type LiveReadQuery, liveReadNameOf } from "./live-read-query.js";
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

export function useSameQuery<Query extends { readonly key: string }>(query: Query): Query {
  const [held, hold] = useState(query);
  const same = held.key === query.key;

  if (!same) hold(query);

  return same ? held : query;
}

type SelectSlice<Slice> = (state: AppStateSnapshot) => Slice | undefined;

interface Seed<Slice> {
  readonly key: string;
  readonly select: SelectSlice<Slice>;
  readonly accountKey: string | undefined;
  readonly kept: Slice | undefined;
}

function useKeptUntilLive<Slice>(
  query: LiveReadQuery<LiveReadName>,
  select: SelectSlice<Slice>,
  live: Slice | undefined,
): Slice | undefined {
  const { appState, keptNow } = useHostData();
  const accountKey = useAccountKey();
  const { key } = query;

  const seedOf = (): Seed<Slice> => {
    const state = appState.now();
    const follow = query.asked?.follow;

    return {
      key,
      select,
      accountKey,
      kept:
        live !== undefined || state === undefined || follow === undefined || keptNow === undefined
          ? undefined
          : select(keptNow(state, [follow])),
    };
  };

  const [held, hold] = useState(seedOf);
  let seed = held;

  if (held.key !== key || held.select !== select || held.accountKey !== accountKey) seed = seedOf();
  else if (live !== undefined && held.kept !== undefined) seed = { ...held, kept: undefined };

  if (seed !== held) hold(seed);

  return live ?? seed.kept;
}

export function useKeptFirst<Slice>(
  query: LiveReadQuery<LiveReadName>,
  select: SelectSlice<Slice>,
): Slice | undefined {
  return useKeptUntilLive(query, select, useAppState(select));
}

const KEPT_ACROSS_RESET: ReadonlySet<LiveReadName> = new Set([LIVE_READ.HELD_TASK]);

const DRAWN_ROWS = new WeakMap<object, unknown>();

const drawnKey = (query: { readonly key: string }) => ["live-read-drawn", query.key];

function useSameRows<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
  read: AppHostRead<AppHostReads[Read]> | undefined,
): AppHostRead<AppHostReads[Read]> | undefined {
  const client = useQueryClient();
  const keeps = KEPT_ACROSS_RESET.has(liveReadNameOf(query));

  const same = useMemo(() => {
    if (!keeps || read?.rows === undefined) return read;
    const kept = client.getQueryCache().get(hashKey(drawnKey(query)));
    const drawn = kept === undefined ? undefined : DRAWN_ROWS.get(kept);

    // SAFETY: the rows drawn for a read's query are that read's rows.
    const rows =
      drawn === undefined ? read.rows : shareAppState(drawn as AppHostReads[Read], read.rows);

    return rows === read.rows ? read : { ...read, rows };
  }, [client, keeps, query, read]);

  const rows = same?.rows;

  useEffect(() => {
    if (!keeps) return undefined;
    const observer = new QueryObserver(client, { queryKey: drawnKey(query), enabled: false });

    return observer.subscribe(() => undefined);
  }, [client, keeps, query]);

  useEffect(() => {
    const kept = client.getQueryCache().get(hashKey(drawnKey(query)));

    if (keeps && kept !== undefined && rows !== undefined) DRAWN_ROWS.set(kept, rows);
  }, [client, keeps, query, rows]);

  return same;
}

function useSelectHeld<Read extends LiveReadName>(query: LiveReadQuery<Read>) {
  return useCallback((state: AppStateSnapshot) => heldAt(state, query), [query]);
}

export function useHeldOver<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
  live: AppHostRead<AppHostReads[Read]> | undefined,
): HeldRead<AppHostReads[Read]> {
  const data = useSameRows(query, useKeptUntilLive(query, useSelectHeld(query), live));

  return useMemo(() => heldRead(data), [data]);
}

export function useFollowHold(): (query: LiveReadQuery<LiveReadName>) => () => void {
  const { acts, holdFollow } = useHostData();
  const accountKey = useAccountKey();

  return useCallback(
    (query) => {
      const follow = query.asked?.follow;

      if (follow === undefined || query.asked?.rests === true) return () => undefined;

      return holdFollow(JSON.stringify([accountKey, query.key]), () => openFollow(acts, follow));
    },
    [acts, holdFollow, accountKey],
  );
}

export function useReadAgain(): <Read extends LiveReadName>(
  query: LiveReadQuery<Read, RetriedFollow<Read>>,
) => Promise<void> {
  const acts = useHostActs();

  return useCallback(
    async (query) => {
      const follow = query.asked?.follow;

      if (follow !== undefined) await askRetry(acts, follow.retry, follow.key);
    },
    [acts],
  );
}

export function useHeld<Read extends LiveReadName>(
  asked: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  const hold = useFollowHold();
  const query = useSameQuery(asked);
  const held = useHeldOver(query, useAppState(useSelectHeld(query)));

  useEffect(() => hold(query), [hold, query]);

  return held;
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
    networkMode: "always",
    mutationFn: async (follow: RetriedFollow<Read>) => askRetry(acts, follow.retry, follow.key),
  });

  const retry = useCallback(async () => {
    const follow = query.asked?.follow;

    if (follow !== undefined) await mutateAsync(follow).catch(() => undefined);
  }, [mutateAsync, query]);

  return { held, retry, retrying };
}

export function useHeldBeforeReleased(holdAll: () => readonly (() => void)[]): void {
  const releases = useRef<readonly (() => void)[]>([]);

  const holdThenRelease = useCallback((next: readonly (() => void)[]) => {
    for (const release of releases.current) release();
    releases.current = next;
  }, []);

  useEffect(() => holdThenRelease(holdAll()), [holdAll, holdThenRelease]);
  useEffect(() => () => holdThenRelease([]), [holdThenRelease]);
}

function useFollowsHeld(queries: readonly LiveReadQuery<LiveReadName>[]): void {
  const hold = useFollowHold();

  useHeldBeforeReleased(useCallback(() => queries.map((query) => hold(query)), [hold, queries]));
}

export function useHeldList<Read extends LiveReadName>(
  asked: readonly LiveReadQuery<Read>[],
): readonly HeldRead<AppHostReads[Read]>[] {
  const { queries } = useSameQuery({ key: hashKey(asked.map(({ key }) => key)), queries: asked });
  useFollowsHeld(queries);

  const reads = useAppState(
    useCallback(
      (state: AppStateSnapshot) => queries.map((query) => heldAt<Read>(state, query)),
      [queries],
    ),
  );

  return useMemo(() => queries.map((_, at) => heldRead(reads?.[at])), [queries, reads]);
}

export function useLiveReads<Read extends LiveReadName>(
  asked: readonly LiveReadQuery<Read, RetriedFollow<Read>>[],
): readonly Omit<LiveReadHeld<AppHostReads[Read]>, "retrying">[] {
  const readAgain = useReadAgain();
  const { queries } = useSameQuery({ key: hashKey(asked.map(({ key }) => key)), queries: asked });
  const helds = useHeldList<Read>(queries);

  return useMemo(
    () =>
      helds.map((held, at) => ({
        held,
        retry: async () => {
          const query = queries[at];

          if (query !== undefined) await readAgain(query).catch(() => undefined);
        },
      })),
    [helds, queries, readAgain],
  );
}
