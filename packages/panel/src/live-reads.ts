import {
  BROWSER_TABS_PLACE,
  type BrowserTabsPlace,
  browserTabsPlaceId,
  browserTabsPlaceKind,
} from "@repo/features/agent-browser-tab-wire";
import {
  type AgentInboxScope,
  type AgentTranscriptKey,
  agentInboxScopeSchema,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PagePlace } from "@repo/features/page-wire";
import {
  COMMENT_SUBJECT,
  type TasksCommentsFollow,
  type TasksLinkStandingParams,
  tasksCommentsFollowSchema,
} from "@repo/features/tasks-view";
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

type LinkStandingKey = TasksLinkStandingParams;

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

const noInput = (): void => undefined;

const agentIn = ([agentId = ""]: readonly LiveReadId[]) => ({ agentId: String(agentId) });

const taskIn = ([taskId = ""]: readonly LiveReadId[]) => ({ taskId: String(taskId) });

const workspaceIn = ([workspaceId = ""]: readonly LiveReadId[]) => ({
  workspaceId: String(workspaceId),
});

export type CommentSubject = TasksCommentsFollow;

const readCommentSubject = Schema.decodeUnknownSync(tasksCommentsFollowSchema);

const LIVE_ACTS = {
  [LIVE_READ.ACCOUNT_PREFERENCES]: { retry: () => askAct(ACT_KIND.AGENTS_PREFERENCES_RETRY) },
  [LIVE_READ.INBOX_ITEMS]: { retry: () => askAct(ACT_KIND.AGENTS_INBOX_ITEMS_RETRY) },
  [LIVE_READ.MODELS]: followAndRetry(
    ACT_KIND.AGENTS_MODELS_FOLLOW,
    ACT_KIND.AGENTS_MODELS_RETRY,
    noInput,
  ),
  [LIVE_READ.PERSON_PAGE]: followAndRetry(
    ACT_KIND.TASKS_PERSON_PAGE_FOLLOW,
    ACT_KIND.TASKS_PERSON_PAGE_RETRY,
    ([workspaceId = "", personId = ""]) => ({
      workspaceId: String(workspaceId),
      personId: String(personId),
    }),
  ),
  [LIVE_READ.TASK_PAGE]: followOnly(ACT_KIND.TASKS_SETTLED_FOLLOW, workspaceIn),
  [LIVE_READ.COMPUTER_USE_STATUS]: followAndRetry(
    ACT_KIND.COMPUTER_USE_STATUS_FOLLOW,
    ACT_KIND.COMPUTER_USE_STATUS_RETRY,
    ([userId = ""]) => ({ userId: String(userId) }),
  ),
  [LIVE_READ.AGENT_FOLLOWERS]: followAndRetry(
    ACT_KIND.AGENTS_FOLLOWERS_FOLLOW,
    ACT_KIND.AGENTS_FOLLOWERS_RETRY,
    ([workspaceId = "", agentId = ""]) => ({
      workspaceId: String(workspaceId),
      agentId: String(agentId),
    }),
  ),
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
  [LIVE_READ.LINK_STANDINGS]: followOnly(
    ACT_KIND.TASKS_LINK_STANDING_FOLLOW,
    ([workspaceId = "", address = ""]) => ({
      workspaceId: String(workspaceId),
      address: String(address),
    }),
  ),
  [LIVE_READ.PAGES]: followOnly(ACT_KIND.TASKS_PAGES_FOLLOW, ([owner, id = ""]) =>
    owner === PAGE_OWNER.AGENT ? { agentId: String(id) } : { taskId: String(id) },
  ),
  [LIVE_READ.BROWSER_TABS]: followOnly(ACT_KIND.TASKS_BROWSER_TABS_FOLLOW, ([kind, id = ""]) =>
    kind === BROWSER_TABS_PLACE.TASK ? { taskId: String(id) } : { agentId: String(id) },
  ),
  [LIVE_READ.HELD_TASK]: followAndRetry(
    ACT_KIND.TASKS_HELD_FOLLOW,
    ACT_KIND.TASKS_HELD_RETRY,
    taskIn,
  ),
  [LIVE_READ.DESCRIPTION_COMMENTS]: followAndRetry(
    ACT_KIND.TASKS_COMMENTS_FOLLOW,
    ACT_KIND.TASKS_COMMENTS_RETRY,
    (_ids, meta) => readCommentSubject(meta?.follow),
  ),
  [LIVE_READ.TRANSCRIPT]: followAndRetry(
    ACT_KIND.AGENTS_TRANSCRIPT,
    ACT_KIND.AGENTS_TRANSCRIPT_RETRY,
    ([agentId = "", callId]) =>
      transcriptOf(String(agentId), callId === undefined ? undefined : String(callId)),
  ),
  [LIVE_READ.HISTORY]: followAndRetry(
    ACT_KIND.TASKS_HISTORY_FOLLOW,
    ACT_KIND.TASKS_HISTORY_RETRY,
    taskIn,
  ),
  [LIVE_READ.WORKSPACE_TOOLS]: followAndRetry(
    ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW,
    ACT_KIND.AGENTS_WORKSPACE_TOOLS_RETRY,
    agentIn,
  ),
  [LIVE_READ.SHOWN_AGENTS]: followAndRetry(
    ACT_KIND.AGENTS_SHOWN_FOLLOW,
    ACT_KIND.AGENTS_SHOWN_RETRY,
    agentIn,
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

function accountIds(accountId: string | undefined): readonly string[] | undefined {
  return accountId === undefined ? undefined : [accountId];
}

export const accountPreferencesQuery = (
  accountId: string | undefined,
  workspaceId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.ACCOUNT_PREFERENCES,
    accountId === undefined || workspaceId === undefined ? undefined : [accountId, workspaceId],
  );

function inWorkspace(
  accountId: string | undefined,
  workspaceId: string | undefined,
): readonly string[] | undefined {
  return accountId === undefined || workspaceId === undefined
    ? undefined
    : [accountId, workspaceId];
}

export const modelsQuery = (accountId: string | undefined, workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.MODELS, inWorkspace(accountId, workspaceId));

export const thisMacHostQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.THIS_MAC_HOST, accountIds(accountId));

export const agentFollowersQuery = (workspaceId: string | undefined, agentId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.AGENT_FOLLOWERS,
    workspaceId === undefined || agentId === undefined ? undefined : [workspaceId, agentId],
  );

export const inboxThreadOlderQuery = (
  workspaceId: string | undefined,
  itemId: string | undefined,
) =>
  liveReadQuery(
    LIVE_READ.INBOX_THREAD_OLDER,
    workspaceId === undefined || itemId === undefined ? undefined : [workspaceId, itemId],
  );

export const personPageQuery = (workspaceId: string | undefined, personId: string | undefined) =>
  liveReadQuery(
    LIVE_READ.PERSON_PAGE,
    workspaceId === undefined || personId === undefined ? undefined : [workspaceId, personId],
  );

export const settledRunQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.TASK_PAGE, workspaceId === undefined ? undefined : [workspaceId]);

export const computerUseStatusQuery = (accountId: string | undefined) =>
  liveReadQuery(LIVE_READ.COMPUTER_USE_STATUS, accountIds(accountId));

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

export const linkStandingQuery = (link: LinkStandingKey | undefined) =>
  liveReadQuery(
    LIVE_READ.LINK_STANDINGS,
    link === undefined ? undefined : [link.workspaceId, link.address],
  );

export const transcriptQuery = (transcript: AgentTranscriptKey | undefined) =>
  liveReadQuery(
    LIVE_READ.TRANSCRIPT,
    transcript === undefined
      ? undefined
      : [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
  );

export const historyQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HISTORY, taskId === undefined ? undefined : [taskId]);

export const pagesQuery = (place: PagePlace | undefined) =>
  liveReadQuery(
    LIVE_READ.PAGES,
    place === undefined
      ? undefined
      : "taskId" in place
        ? [PAGE_OWNER.TASK, place.taskId]
        : [PAGE_OWNER.AGENT, place.agentId],
  );

export const browserTabsQuery = (place: BrowserTabsPlace | undefined) =>
  liveReadQuery(
    LIVE_READ.BROWSER_TABS,
    place === undefined ? undefined : [browserTabsPlaceKind(place), browserTabsPlaceId(place)],
  );

export const heldTaskQuery = (taskId: string | undefined) =>
  liveReadQuery(LIVE_READ.HELD_TASK, taskId === undefined ? undefined : [taskId]);

function commentsFollowOf({ taskId, pageId, mediaId }: CommentSubject): CommentSubject {
  return {
    ...(taskId === undefined ? undefined : { taskId }),
    ...(pageId === undefined ? undefined : { pageId }),
    ...(mediaId === undefined ? undefined : { mediaId }),
  };
}

export const descriptionCommentsQuery = (subject: CommentSubject | undefined) =>
  liveReadQuery(
    LIVE_READ.DESCRIPTION_COMMENTS,
    subject === undefined
      ? undefined
      : subject.pageId !== undefined
        ? [COMMENT_SUBJECT.PAGE, subject.pageId]
        : subject.mediaId !== undefined
          ? [COMMENT_SUBJECT.MEDIA, subject.mediaId]
          : [COMMENT_SUBJECT.DESCRIPTION, subject.taskId ?? ""],
    subject === undefined ? undefined : { follow: commentsFollowOf(subject) },
  );

function oneId(id: string | undefined): readonly string[] | undefined {
  return id === undefined ? undefined : [id];
}

export const workspaceToolsQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_TOOLS, oneId(agentId));

export const shownAgentQuery = (agentId: string | undefined) =>
  liveReadQuery(LIVE_READ.SHOWN_AGENTS, oneId(agentId));

export const workspacePhotoQuery = (workspaceId: string | undefined) =>
  liveReadQuery(LIVE_READ.WORKSPACE_PHOTOS, oneId(workspaceId));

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
