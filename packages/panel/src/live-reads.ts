import {
  type AgentInboxScope,
  type AgentTranscriptKey,
  agentInboxScopeSchema,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppHostRead,
  type AppHostReads,
  type AppStateSnapshot,
  HOST_READ_SLICE,
  KEYS_ON,
  OWN_TRANSCRIPT,
  READ_KEY_DEPTH,
} from "@repo/host/app-state";
import { shareAppState } from "@repo/host/app-state-reads";
import type { LiveFollowKind, LiveRetryKind, PortActKind } from "@repo/host/contract";
import type { HeldRead } from "@repo/host/held-read";
import {
  POOL_ROWS_SHOWN,
  type PoolKind,
  type PoolKindIndex,
  poolRowsFollowSchema,
} from "@repo/host/pool-rows";
import {
  type LiveReadQuery as HostReadQuery,
  liveReadQuery as hostReadQuery,
  type LiveReadFollow,
  type LiveReadHeld,
  useFollowHold,
  useHeld as useHostHeld,
  useLiveRead as useHostLiveRead,
} from "@repo/host/react";
import {
  type Query,
  type QueryClient,
  type QueryKey,
  type QueryMeta,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Effect, Record as EffectRecord, Predicate, Schema } from "effect";
import { useEffect } from "react";
import { type ActVariables, askAct, sendAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";
import { rendererPromise } from "./renderer-runtime.js";
import { appStateQuery, onDocumentWritten } from "./use-app-state.js";

type LiveReadName = keyof AppHostReads;

type LiveReadId = string | number;

type LiveReadKey<Read extends LiveReadName> = readonly [Read, ...LiveReadId[]];

class LiveReadFailed extends Error {
  constructor(
    readonly read: LiveReadName,
    cause: FailureFacts | undefined,
  ) {
    super(`The host could not read ${read}.`, cause === undefined ? undefined : { cause });
    this.name = "LiveReadFailed";
  }
}

type InboxHolderKey = AgentInboxScope;

const readHolder = Schema.decodeUnknownSync(agentInboxScopeSchema);

const readPoolRowsFollow = Schema.decodeUnknownSync(poolRowsFollowSchema);

function shownIn(meta: QueryMeta | undefined): number | undefined {
  const follow = meta?.follow;

  const shows =
    Predicate.hasProperty(follow, "shows") && Predicate.isNumber(follow.shows)
      ? follow.shows
      : Number.NaN;

  return shows >= POOL_ROWS_SHOWN.FEWEST
    ? Math.min(Math.ceil(shows), POOL_ROWS_SHOWN.MOST)
    : undefined;
}

type LiveRetry = (ids: readonly LiveReadId[], meta: QueryMeta | undefined) => Promise<void>;

interface AskedFollow {
  readonly kind: LiveFollowKind;
  readonly key: unknown;
  readonly retry?: PortActKind;
}

interface LiveActs {
  readonly follow?: InputOf<AskedFollow>;
  readonly retry?: LiveRetry;
}

type InputOf<Input> = (ids: readonly LiveReadId[], meta: QueryMeta | undefined) => Input;

function followOnly<Follow extends LiveFollowKind>(
  follow: Follow,
  inputOf: InputOf<ActVariables<Follow>>,
) {
  return {
    follow: (ids, meta) => ({ kind: follow, key: inputOf(ids, meta) }),
  } satisfies LiveActs;
}

function followAndRetry<Follow extends LiveFollowKind, Retry extends LiveRetryKind<Follow>>(
  follow: Follow,
  retry: Retry,
  inputOf: InputOf<ActVariables<Follow> & ActVariables<Retry>>,
) {
  return {
    follow: (ids, meta) => ({ kind: follow, key: inputOf(ids, meta), retry }),
    retry: async (ids, meta) => {
      await sendAct(retry, inputOf(ids, meta));
    },
  } satisfies LiveActs;
}

const workspaceIn = ([workspaceId = ""]: readonly LiveReadId[]) => ({
  workspaceId: String(workspaceId),
});

const LIVE_ACTS = {
  [LIVE_READ.INBOX_ITEMS]: { retry: () => askAct(ACT_KIND.AGENTS_INBOX_ITEMS_RETRY) },
  [LIVE_READ.TASK_PAGE]: followOnly(ACT_KIND.TASKS_SETTLED_FOLLOW, workspaceIn),
  [LIVE_READ.INBOX_THREAD_OLDER]: followOnly(
    ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW,
    ([workspaceId = "", itemId = ""]) => ({
      workspaceId: String(workspaceId),
      itemId: String(itemId),
    }),
  ),
  [LIVE_READ.HOLDER_INBOX]: followAndRetry(
    ACT_KIND.AGENTS_INBOX_FOLLOW,
    ACT_KIND.AGENTS_INBOX_RETRY,
    ([kind, id]) => readHolder({ kind, id }),
  ),
  [LIVE_READ.POOL_ROWS]: followAndRetry(
    ACT_KIND.POOL_ROWS_FOLLOW,
    ACT_KIND.POOL_ROWS_RETRY,
    ([kind, index, value], meta) => {
      const shows = shownIn(meta);

      return readPoolRowsFollow({
        kind,
        index,
        value,
        ...(shows === undefined ? undefined : { shows }),
      });
    },
  ),
  [LIVE_READ.POOL_THREAD]: followAndRetry(
    ACT_KIND.POOL_THREAD_FOLLOW,
    ACT_KIND.POOL_THREAD_RETRY,
    ([agentId = "", root = ""]) => ({ agentId: String(agentId), root: String(root) }),
  ),
  [LIVE_READ.POOL_TURNS]: followAndRetry(
    ACT_KIND.POOL_TURNS_FOLLOW,
    ACT_KIND.POOL_TURNS_RETRY,
    ([agentId = "", call = OWN_TRANSCRIPT], meta) => {
      const shows = shownIn(meta);

      return {
        agentId: String(agentId),
        ...(call === OWN_TRANSCRIPT ? undefined : { call: String(call) }),
        ...(shows === undefined ? undefined : { shows }),
      };
    },
  ),
  [LIVE_READ.TRANSCRIPT]: followAndRetry(
    ACT_KIND.AGENTS_TRANSCRIPT,
    ACT_KIND.AGENTS_TRANSCRIPT_RETRY,
    ([agentId = "", callId]) =>
      transcriptOf(String(agentId), callId === undefined ? undefined : String(callId)),
  ),
} satisfies Readonly<Partial<Record<LiveReadName, LiveActs>>>;

type RetriedReadName = {
  [Read in keyof typeof LIVE_ACTS]: (typeof LIVE_ACTS)[Read] extends { readonly retry: LiveRetry }
    ? Read
    : never;
}[keyof typeof LIVE_ACTS];

type FollowedReadName = {
  [Read in RetriedReadName]: (typeof LIVE_ACTS)[Read] extends {
    readonly follow: InputOf<AskedFollow>;
  }
    ? Read
    : never;
}[RetriedReadName];

const ACTS_OF_READ: Readonly<Partial<Record<LiveReadName, LiveActs>>> = LIVE_ACTS;

function transcriptOf(agentId: string, callId: string | undefined): AgentTranscriptKey {
  const kind = TRANSCRIPT_KIND.AGENT;

  return callId === undefined || callId === OWN_TRANSCRIPT
    ? { kind, agentId }
    : { kind, agentId, callId };
}

const LIVE_QUERY_READS = EffectRecord.keys(HOST_READ_SLICE);

const MOVED: ReadonlySet<string> = new Set<LiveReadName>(LIVE_QUERY_READS);

function depthOf(read: LiveReadName): number {
  const slice = HOST_READ_SLICE[read];

  if (slice.on === KEYS_ON.ROWS) return 0;

  return READ_KEY_DEPTH[slice.keys];
}

function readsIn<Held>(
  held: Held,
  depth: number,
  ids: readonly string[] = [],
): readonly { readonly ids: readonly string[]; readonly held: unknown }[] {
  if (depth === 0) return held === undefined ? [] : [{ ids, held }];

  if (!Predicate.isObjectOrArray(held)) return [];

  return Object.entries(held).flatMap(([id, below]) => readsIn(below, depth - 1, [...ids, id]));
}

function isLiveReadId(id: unknown): id is LiveReadId {
  return Predicate.isString(id) || Predicate.isNumber(id);
}

function heldAt<Read extends LiveReadName>(
  document: AppStateSnapshot | undefined,
  read: Read,
  ids: readonly LiveReadId[],
): AppHostRead<AppHostReads[Read]> | undefined {
  let at: unknown = document?.[read];

  for (const segment of ids.map(String)) {
    at =
      Predicate.isObjectOrArray(at) &&
      Object.hasOwn(at, segment) &&
      Predicate.hasProperty(at, segment)
        ? at[segment]
        : undefined;
  }

  // SAFETY: what a read's slice holds at its whole path of ids is that read (`@repo/host`'s `HOST_READ_SLICE`).
  return at as AppHostRead<AppHostReads[Read]> | undefined;
}

function isAppState(query: Query): boolean {
  return query.queryKey[0] === QUERY_ROOT.APP_STATE;
}

function liveReadOf(
  queryKey: QueryKey,
): { readonly read: LiveReadName; readonly ids: readonly LiveReadId[] } | undefined {
  const [name, ...ids] = queryKey;

  if (!Predicate.isString(name) || !MOVED.has(name)) return undefined;
  // SAFETY: `MOVED` holds live read names alone.
  const read = name as LiveReadName;

  if (ids.length !== depthOf(read)) return undefined;

  if (!ids.every(isLiveReadId)) return undefined;

  return { read, ids };
}

function firstAnswer<Read extends LiveReadName>(
  client: QueryClient,
  read: Read,
  ids: readonly LiveReadId[],
): Effect.Effect<AppHostReads[Read], LiveReadFailed> {
  return Effect.callback<AppHostReads[Read], LiveReadFailed>((resume) => {
    let stop: (() => void) | undefined;
    let answered = false;

    const settle = (): void => {
      const held = heldAt(client.getQueryData(appStateQuery.queryKey), read, ids);

      if (answered || (held?.rows === undefined && held?.failed !== true)) return;
      answered = true;
      stop?.();
      resume(
        held.rows === undefined
          ? Effect.fail(new LiveReadFailed(read, held.cause))
          : Effect.succeed(held.rows),
      );
    };

    settle();

    if (answered) return;
    stop = onDocumentWritten(client, settle);

    return Effect.sync(() => stop());
  });
}

const AT_REST = "at-rest";

function restingKey<Read extends LiveReadName>(read: Read): LiveReadKey<Read> {
  return depthOf(read) === 0 ? [read, AT_REST] : [read];
}

function liveReadQuery<Read extends LiveReadName>(
  read: Read,
  ids: readonly LiveReadId[] | undefined,
  meta?: QueryMeta,
) {
  const queryKey: LiveReadKey<Read> = ids === undefined ? restingKey(read) : [read, ...ids];

  return queryOptions({
    queryKey,
    ...(meta !== undefined && { meta }),
    queryFn: ({ client, signal }) =>
      rendererPromise(firstAnswer(client, read, ids ?? []), signal).then(
        (answered) =>
          heldAt(client.getQueryData(appStateQuery.queryKey), read, ids ?? [])?.rows ?? answered,
      ),
    enabled: ids !== undefined,
    staleTime: Infinity,
    structuralSharing: shareAppState,
    retry: false,
    retryOnMount: false,
  });
}

type LiveReadQuery<Read extends LiveReadName> = ReturnType<typeof liveReadQuery<Read>>;

function hostQueryOf<Read extends LiveReadName>(query: {
  readonly queryKey: LiveReadKey<Read>;
  readonly enabled?: unknown;
  readonly meta?: QueryMeta | undefined;
}): HostReadQuery<Read> {
  const live = liveReadOf(query.queryKey);

  if (live === undefined) return hostReadQuery(query.queryKey[0], undefined);

  const follow = ACTS_OF_READ[live.read]?.follow?.(live.ids, query.meta);

  // SAFETY: `liveReadOf` holds the ids to the read's own depth, and `LIVE_ACTS` pairs the read with its own follow.
  const asked = {
    ids: live.ids.map(String) as readonly string[],
    follow: follow as LiveReadFollow<Read> | undefined,
    ...(query.enabled === false && { rests: true }),
  } as HostReadQuery<Read>["asked"];

  return hostReadQuery(query.queryKey[0], asked);
}

export function useHeld<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  useQuery({ ...query, notifyOnChangeProps: [] });

  return useHostHeld(hostQueryOf(query));
}

export async function retryLiveRead<Read extends RetriedReadName>(
  query: LiveReadQuery<Read>,
): Promise<void> {
  const live = liveReadOf(query.queryKey);

  if (live !== undefined) await ACTS_OF_READ[live.read]?.retry?.(live.ids, query.meta);
}

export function useLiveRead<Read extends FollowedReadName>(
  query: LiveReadQuery<Read>,
): LiveReadHeld<AppHostReads[Read]> {
  useQuery({ ...query, notifyOnChangeProps: [] });

  // SAFETY: every read of `FollowedReadName` has a retry beside its follow in `LIVE_ACTS`.
  return useHostLiveRead<Read>(hostQueryOf(query) as Parameters<typeof useHostLiveRead<Read>>[0]);
}

export const inboxThreadOlderQuery = (
  workspaceId: string | undefined,
  itemId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INBOX_THREAD_OLDER,
    workspaceId === undefined || itemId === undefined ? undefined : [workspaceId, itemId],
  );

export const settledRunQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.TASK_PAGE, workspaceId === undefined ? undefined : [workspaceId]);

export const inboxItemsQuery = (followed = true) =>
  liveReadQuery(LIVE_READ.INBOX_ITEMS, followed ? [] : undefined);

export const inboxFoundQuery = (place: InboxSearchPlace | undefined) =>
  liveReadQuery(LIVE_READ.INBOX_FOUND, place === undefined ? undefined : [place]);

export const holderInboxQuery = (holder: InboxHolderKey | undefined) =>
  liveReadQuery(
    LIVE_READ.HOLDER_INBOX,
    holder === undefined ? undefined : [holder.kind, holder.id],
  );

export const poolRowsQuery = <Kind extends PoolKind>(
  kind: Kind,
  index: PoolKindIndex<Kind>,
  value: string | undefined,
  shows?: number,
) =>
  liveReadQuery(
    LIVE_READ.POOL_ROWS,
    value === undefined || value.length === 0 ? undefined : [kind, index, value],
    shows === undefined ? undefined : { follow: { shows } },
  );

export const poolThreadQuery = (agentId: string, root: string | undefined) =>
  liveReadQuery(LIVE_READ.POOL_THREAD, root === undefined ? undefined : [agentId, root]);

export const poolTurnsQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.POOL_TURNS,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

export const transcriptQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.TRANSCRIPT,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

function writeLiveReads(client: QueryClient): void {
  const document = client.getQueryData(appStateQuery.queryKey);

  if (document === undefined) return;

  for (const read of LIVE_QUERY_READS) {
    for (const { ids, held } of readsIn(document[read], depthOf(read))) {
      // SAFETY: what a read's slice holds at its whole path of ids is that read (`@repo/host`'s `HOST_READ_SLICE`).
      const rows = (held as AppHostRead<AppHostReads[typeof read]>).rows;
      const queryKey = [read, ...ids];

      if (rows !== undefined && rows !== client.getQueryData(queryKey)) {
        client.getQueryCache().build(client, { queryKey, structuralSharing: shareAppState });
        client.setQueryData(queryKey, rows);
      }
    }
  }

  for (const query of client.getQueryCache().getAll()) {
    const live = liveReadOf(query.queryKey);

    if (live === undefined) continue;
    const held = heldAt(document, live.read, live.ids);
    const cleared = query.state.status === "success" && held?.rows === undefined;
    const recovered = query.state.status === "error" && held?.failed !== true;

    if (cleared || recovered) {
      void client.resetQueries({ queryKey: query.queryKey, exact: true });
    }
  }
}

function useLiveReadSubscription(): void {
  const client = useQueryClient();
  const holdFollow = useFollowHold();
  useEffect(() => {
    const cache = client.getQueryCache();
    const follows = new Map<Query, () => void>();

    const letGo = (query: Query): void => {
      follows.get(query)?.();
      follows.delete(query);
    };

    const hold = (query: Query): void => {
      const live = liveReadOf(query.queryKey);

      if (live === undefined) return;
      const followed = follows.has(query);

      if (query.isActive() && !followed) {
        const queryKey: LiveReadKey<LiveReadName> = [live.read, ...live.ids];
        const newestReader = query.observers.at(-1);
        const { meta } = newestReader?.options ?? query;
        follows.set(query, holdFollow(hostQueryOf({ queryKey, meta })));
      }

      if (!query.isActive() && followed) letGo(query);
    };

    const unsubscribe = cache.subscribe((event) => {
      if (isAppState(event.query)) {
        if (event.type === "updated") writeLiveReads(client);

        return;
      }

      if (event.type === "removed") letGo(event.query);

      if (
        event.type === "observerAdded" ||
        event.type === "observerRemoved" ||
        event.type === "observerOptionsUpdated"
      ) {
        hold(event.query);
      }
    });

    writeLiveReads(client);

    for (const query of cache.getAll()) hold(query);

    return () => {
      unsubscribe();

      for (const release of follows.values()) release();
    };
  }, [client, holdFollow]);
}

export function LiveReadSubscription(): null {
  useLiveReadSubscription();

  return null;
}
