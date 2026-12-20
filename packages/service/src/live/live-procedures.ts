import type { ContractedRouter } from "@orpc/server";
import type { LiveStatement } from "@repo/database/core/live-statement";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  readSyncWindow,
  SYNC_LOG,
  syncStanding,
  syncWindowOf,
} from "@repo/database/models/sync-log";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { presentedClient } from "@repo/features/client-identity";
import type { HostedContract } from "@repo/features/contract";
import {
  type AnyLiveRead,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveReadInput,
  type LiveReadParams,
} from "@repo/features/live-read";
import {
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_POLL_URL,
  LIVE_READ_HOLD,
  LIVE_USER_QUERY,
  liveDigestOf,
  liveDigestOn,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { Clock, Duration, Effect, Record as EffectRecord, Hash, Option, Predicate } from "effect";
import { SqlClient } from "effect/sql";
import { pluginWriteOrUnavailable } from "../accounts/workspace-create.js";
import { chiefsOfStaffEnsured } from "../agents/chief-of-staff.js";
import { afterResponse } from "../http/after-response.js";
import { heldOrStanding } from "../http/held-read.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  accountMiddleware,
  type HostedProcedureContext,
  heldReadMiddleware,
  hosted,
} from "../orpc/base.js";
import { type LiveTopics, ownMovedKeys, syncMovedOf } from "../sync/live-query.js";
import {
  countLook,
  LOOK_KIND,
  type LookGate,
  lookGate,
  SyncTail,
  tailCovers,
  tailRowsFrom,
} from "../sync/tail.js";
import { NO_TOPICS } from "../sync/watch.js";
import { LIVE_ANSWER_ATTRIBUTE, WHOLE_REASON, type WholeReason } from "./answer-span.js";
import { pageParents, pageTokenOf } from "./live-pages.js";
import {
  type BoundLiveRead,
  type PartOf,
  WATCHED_LOOK,
  WithheldHealedAt,
} from "./live-read-binding.js";
import { type LiveSealer, NO_ROWS_DIGEST, pollSealer } from "./poll-sealer.js";
import { accountInboxRead } from "./reads/account-inbox.js";
import { accountPreferencesRead } from "./reads/account-preferences.js";
import { agentFollowersRead } from "./reads/agent-followers.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentSuggestionRead } from "./reads/agent-suggestion.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import {
  automationRunsRead,
  automationsRead,
  automationWorkspaceRunsRead,
} from "./reads/automations.js";
import { agentBrowserTabsRead, taskBrowserTabsRead } from "./reads/browser-tabs.js";
import { composerDraftsRead } from "./reads/composer-drafts.js";
import { hostsRead } from "./reads/hosts.js";
import { inboxItemsRead } from "./reads/inbox-items.js";
import { inboxOlderRead } from "./reads/inbox-older.js";
import { inboxSearchRead } from "./reads/inbox-search.js";
import { inboxThreadRead } from "./reads/inbox-thread.js";
import { installedSkillsRead } from "./reads/installed-skills.js";
import { integrationStatusesRead } from "./reads/integration-statuses.js";
import { laterRead } from "./reads/later.js";
import { machineAsksRead } from "./reads/machine-asks.js";
import { machineCommandsRead } from "./reads/machine-commands.js";
import { machinesRead } from "./reads/machines.js";
import { managerChatRead, managerChatThreadRead } from "./reads/manager-chat.js";
import {
  managerChatPinRowsRead,
  managerChatPinsRead,
  managerThreadRowsRead,
  managerThreadsRead,
} from "./reads/manager-threads.js";
import { mediaCommentsRead } from "./reads/media-comments.js";
import { messageSearchRead } from "./reads/message-search.js";
import { messagesRead } from "./reads/messages.js";
import { pageCommentsRead } from "./reads/page-comments.js";
import { agentPagesRead, taskPagesRead } from "./reads/pages.js";
import {
  pullRequestChaptersRead,
  repositoryPullRequestChaptersRead,
} from "./reads/pull-request-chapters.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";
import { taskInboxRead } from "./reads/scope-inbox.js";
import { sidebarRead } from "./reads/sidebar.js";
import { taskCommentsRead } from "./reads/task-comments.js";
import { taskHistoryRead } from "./reads/task-history.js";
import { taskRecordRead } from "./reads/task-record.js";
import {
  personPageRead,
  taskPageRead,
  taskRelationsRead,
  taskRowsRead,
  taskSearchRead,
  tasksRead,
} from "./reads/tasks.js";
import { viewChoicesRead } from "./reads/view-choices.js";
import { workspaceEnvironmentRead } from "./reads/workspace-environment.js";
import { workspaceIntegrationsRead } from "./reads/workspace-integrations.js";
import { workspaceInvitationsRead } from "./reads/workspace-invitations.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";
import { workspaceMemoriesRead } from "./reads/workspace-memories.js";
import { workspaceSandboxMovedRead } from "./reads/workspace-sandbox-moved.js";
import { workspacesRead } from "./reads/workspaces.js";

export interface LiveProcedureSeams {
  resolveUserId: UserIdResolver;
  workspaces: WorkspaceSeams;
}

const LIVE_POLL_HOLD = {
  LOOK: Duration.seconds(3),
  WATCHED_LOOK,
  HOLD: LIVE_READ_HOLD,
} as const;

const LIVE_PART_CONCURRENCY = 3;

const PARTS_READ = {
  SIDE_BY_SIDE: "side-by-side",
  ONE_CONNECTION: "one-connection",
} as const;

type PartsRead = (typeof PARTS_READ)[keyof typeof PARTS_READ];

function partsReadOf(first: boolean): PartsRead {
  return first ? PARTS_READ.SIDE_BY_SIDE : PARTS_READ.ONE_CONNECTION;
}

function wokenBy<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  txids: readonly string[],
): Record<Part, SealedLiveQueryWire> {
  if (txids.length === 0) return queries;

  // SAFETY: every part is kept, each with the txids beside it.
  return Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(queries).map(([part, sealed]) => [
      part,
      { ...sealed, txids },
    ]),
  ) as Record<Part, SealedLiveQueryWire>;
}

interface ReadParts<Part extends string> {
  readonly url: string;
  readonly queries: Record<Part, SealedLiveQueryWire>;
}

type PartRead = (sealer: LiveSealer) => LiveSealer["seal"];

function movingFolded<Part extends string>(
  read: ReadParts<Part>,
  on: Part,
  moving: string,
): ReadParts<Part> {
  const part = read.queries[on];
  const digest = `${part.digest ?? ""}~${Hash.string(moving)}`;

  return { ...read, queries: { ...read.queries, [on]: { ...part, digest } } };
}

function onOneConnection<A, E, R>(sql: SqlClient.SqlClient, effect: Effect.Effect<A, E, R>) {
  return Effect.scoped(
    Effect.flatMap(sql.reserve, (connection) =>
      Effect.provideService(effect, sql.transactionService, [connection, 0]),
    ),
  );
}

function readParts<Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  how: PartRead,
  reading: PartsRead,
): Effect.Effect<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) => {
    const sealer = pollSealer(sql);
    const read = how(sealer);
    const entries = Object.entries<LiveStatement>(statements);
    const oneConnection = reading === PARTS_READ.ONE_CONNECTION && entries.length > 1;

    const parts = Effect.forEach(
      entries,
      ([part, statement]) => Effect.map(read(statement), (sealed) => [part, sealed] as const),
      { concurrency: oneConnection ? 1 : LIVE_PART_CONCURRENCY },
    );

    return Effect.map(oneConnection ? onOneConnection(sql, parts) : parts, (sealed) => ({
      url: sealer.url,
      // SAFETY: every part of `statements` is read above, and no other.
      queries: Object.fromEntries(sealed) as Record<Part, SealedLiveQueryWire>,
    }));
  }).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));
}

const heldParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string, R>(
  looked: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  read: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  moved: (standing: ReadParts<Part>) => boolean,
  topics: readonly SyncTopic[],
  look: Duration.Duration,
  gated: Effect.Effect<Option.Option<LookGate>>,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, R> {
  const held = yield* heldOrStanding(looked, moved, topics, look, LIVE_POLL_HOLD.HOLD, gated);

  if (!held.moved) return held.read;
  const answer = yield* read;

  if (onWoken !== undefined && Option.isSome(held.heardAt)) yield* onWoken(held.heardAt.value);

  return { ...answer, queries: wokenBy(answer.queries, held.txids) };
});

function standingDigest<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  heldOn: readonly Part[] | undefined,
) {
  return heldOn === undefined ? liveDigestOf(queries) : liveDigestOn(queries, heldOn);
}

interface HeldLook {
  readonly read: string;
  readonly gated: Effect.Effect<Option.Option<LookGate>>;
}

function heldLookOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  topics: readonly SyncTopic[],
): HeldLook {
  return { read: query.name, gated: lookGate({ name: query.name, tables: query.reads, topics }) };
}

function ownLook<A, E, R>(held: HeldLook, look: Effect.Effect<A, E, R>) {
  return Effect.tap(look, () => countLook(held.read, LOOK_KIND.OWN));
}

const sealedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  held: HeldLook,
  topics: readonly SyncTopic[] = NO_TOPICS,
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly Part[],
  olderParts?: readonly Part[],
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  const after = asked[LIVE_POLL.AFTER];
  const read = readParts(statements, (sealer) => sealer.seal, partsReadOf(after === undefined));

  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined);

  if (after === undefined) return yield* read;

  return yield* heldParts(
    ownLook(
      held,
      readParts(statements, (sealer) => sealer.digest, PARTS_READ.ONE_CONNECTION),
    ),
    read,
    (standing) =>
      standingDigest(standing.queries, heldOn) !== after &&
      (olderParts === undefined || liveDigestOn(standing.queries, olderParts) !== after),
    topics,
    look,
    held.gated,
  );
});

function topicsNamed(named: LiveTopics) {
  return Effect.isEffect(named) ? hostedStoreOrUnavailable(named) : Effect.succeed(named);
}

function topicsOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
) {
  return topicsNamed(query.topics(params));
}

const queryParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  const statements = query.statements(params);

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const held = asked[LIVE_POLL.AFTER] !== undefined;
  const topics = held ? yield* topicsOf(query, params) : NO_TOPICS;

  return yield* sealedParts(
    statements.value,
    asked,
    heldLookOf(query, topics),
    topics,
    look,
    heldOn,
    olderParts,
  );
});

function cursorMoved<Part extends string>(
  read: ReadParts<Part>,
  after: string | undefined,
  followedParts: readonly Part[] | undefined,
) {
  const pastCursor = Object.values<SealedLiveQueryWire>(read.queries).some(
    ({ cursor, digest }) =>
      cursor !== undefined && (cursor.past === undefined || digest !== NO_ROWS_DIGEST),
  );

  return (
    pastCursor ||
    (liveDigestOf(read.queries) !== after &&
      (followedParts === undefined || liveDigestOn(read.queries, followedParts) !== after))
  );
}

const cursorParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  const following = query.cursor;
  const cursor = asked[LIVE_POLL.CURSOR];

  if (following === undefined || cursor === undefined) {
    return yield* queryParts(query, params, asked, look);
  }

  const followed: ReadonlySet<string> = new Set(following.parts);

  const polled = (how: PartRead, reading: PartsRead) =>
    Effect.gen(function* () {
      const standing = yield* following
        .standing(params)
        .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

      const past = standing.stands(cursor) ? cursor : undefined;
      const statements = query.statements(params, past);

      if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      const { moving } = following;

      const [parts, moved] = yield* Effect.all(
        [
          readParts(statements.value, how, reading),
          moving === undefined
            ? Effect.succeed(undefined)
            : moving.read(params).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE)),
        ],
        { concurrency: reading === PARTS_READ.ONE_CONNECTION ? 1 : 2 },
      );

      const read =
        moving === undefined || moved === undefined ? parts : movingFolded(parts, moving.on, moved);

      const at = { ...(past === undefined ? undefined : { past }), next: standing.next };

      return {
        ...read,
        // SAFETY: every part is kept, each cursor part with where it stands beside it.
        queries: Object.fromEntries(
          Object.entries<SealedLiveQueryWire>(read.queries).map(([part, sealed]) => [
            part,
            followed.has(part) ? { ...sealed, cursor: at } : sealed,
          ]),
        ) as Record<PartOf<Read>, SealedLiveQueryWire>,
      };
    });

  const after = asked[LIVE_POLL.AFTER];
  const read = polled((sealer) => sealer.seal, partsReadOf(after === undefined));

  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined);

  if (after === undefined) return yield* read;
  const topics = yield* topicsOf(query, params);
  const held = heldLookOf(query, topics);

  return yield* heldParts(
    ownLook(
      held,
      polled((sealer) => sealer.digest, PARTS_READ.ONE_CONNECTION),
    ),
    read,
    (standing) => cursorMoved(standing, after, followedParts),
    topics,
    look,
    held.gated,
    onWoken,
  );
});

function liveQueryParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look?: Duration.Duration,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  return queryParts(query, params, asked, look, heldOn, olderParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}

function liveCursorParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look?: Duration.Duration,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  return cursorParts(query, params, asked, look, onWoken, followedParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}

const syncIdOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  sync: string,
): Effect.fn.Return<number | undefined, HostedRefusal> {
  if (sync === "") return undefined;
  const id = Number(sync);

  if (!/^\d{1,16}$/.test(sync) || !Number.isSafeInteger(id)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return id;
});

interface DeltaStanding {
  readonly settled: number;
  readonly heldBack: boolean;
  readonly window: Effect.Success<ReturnType<typeof readSyncWindow>>;
  readonly whole: boolean;
  readonly because: WholeReason | undefined;
}

function wholeBecause(standing: {
  readonly from: number | undefined;
  readonly settled: number;
  readonly floor: number | undefined;
  readonly rows: number;
  readonly admissionMoved: boolean;
  readonly moved: boolean;
  readonly withheldHealedAt: number | undefined;
}): WholeReason | undefined {
  if (standing.from === undefined) return WHOLE_REASON.NO_SYNC;

  if (standing.from > standing.settled) return WHOLE_REASON.PAST_SETTLED;

  if (standing.floor !== undefined && standing.from < standing.floor) return WHOLE_REASON.BELOW_LOG;

  if (standing.rows > SYNC_LOG.MOST) return WHOLE_REASON.TOO_FAR_BEHIND;

  if (standing.admissionMoved) return WHOLE_REASON.ADMISSION_MOVED;

  if (standing.moved) return WHOLE_REASON.MOVED;

  const healedAt = standing.withheldHealedAt;

  return healedAt !== undefined && standing.from < healedAt && healedAt <= standing.settled
    ? WHOLE_REASON.WITHHELD_HELD
    : undefined;
}

function syncedParts<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  sync: { readonly past?: string; readonly next: string; readonly heldBack?: true },
  gone: ReadonlyMap<Part, readonly string[]>,
): Record<Part, SealedLiveQueryWire> {
  // SAFETY: every part is kept, each with where it stands beside it.
  return Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(queries).map(([part, sealed]) => {
      if (sync.past === undefined) return [part, { ...sealed, sync }];
      const { snapshot: _snapshot, ...delta } = sealed;
      // SAFETY: the queries are keyed by the read's own parts.
      const ofPart = gone.get(part as Part) ?? [];

      return [part, { ...delta, sync, ...(ofPart.length !== 0 && { gone: ofPart }) }];
    }),
  ) as Record<Part, SealedLiveQueryWire>;
}

function unmovedParts<Part extends string>(parts: readonly Part[]): Effect.Effect<ReadParts<Part>> {
  return Effect.map(Clock.currentTimeMillis, (now) => {
    const none: SealedLiveQueryWire = {
      capability: LIVE_POLL_URL,
      queryFingerprint: LIVE_POLL_URL,
      expiresAt: now,
      rows: [],
    };

    // SAFETY: every part named is answered, and no other.
    return {
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(parts.map((part) => [part, none])) as Record<
        Part,
        SealedLiveQueryWire
      >,
    };
  });
}

function rowIds(sealed: SealedLiveQueryWire, key: string): ReadonlySet<string> {
  return new Set(
    (sealed.rows ?? []).flatMap((row) => {
      const id = Predicate.isObject(row) ? row[key] : undefined;

      return id === undefined ? [] : [String(id)];
    }),
  );
}

interface DeltaNarrowed<Part extends string> {
  readonly read: ReadParts<Part>;
  readonly gone: ReadonlyMap<Part, readonly string[]>;
}

interface DeltaLook<Part extends string> {
  readonly standing: DeltaStanding;
  readonly narrowed: Option.Option<DeltaNarrowed<Part>>;
}

function carriesAny<Part extends string>({ read, gone }: DeltaNarrowed<Part>): boolean {
  return (
    Object.values<SealedLiveQueryWire>(read.queries).some(({ rows }) => (rows ?? []).length > 0) ||
    [...gone.values()].some((ids) => ids.length > 0)
  );
}

const narrowedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<DeltaNarrowed<PartOf<Read>>, HostedRefusal, SqlClient.SqlClient> {
  const statements = delta.statements(params, syncMovedOf(rows));

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  const read = yield* readParts(
    statements.value,
    (sealer) => sealer.rows,
    PARTS_READ.ONE_CONNECTION,
  );

  const withheld = delta.withheld?.(params, syncMovedOf(rows));
  const gone = new Map<PartOf<Read>, readonly string[]>();

  for (const [part, keys] of ownMovedKeys(delta.own, rows)) {
    const found = rowIds(read.queries[part], delta.own.get(part)?.key ?? "");
    const missed = [...keys].filter((key) => !found.has(key));
    const kept = missed.length === 0 ? new Set() : yield* withheldKeys(withheld?.[part]);
    gone.set(part, missed.filter((key) => !kept.has(key)).toSorted());
  }

  return { read, gone };
});

const withheldKeys = /* @__PURE__ */ Effect.fnUntraced(function* (
  statement: Option.Option<LiveStatement> | undefined,
): Effect.fn.Return<ReadonlySet<string>, HostedRefusal, SqlClient.SqlClient> {
  if (statement === undefined) return new Set<string>();

  if (Option.isNone(statement)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql
    .unsafe<{ readonly id: string }>(statement.value.sql, [...statement.value.params])
    .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

  return new Set(rows.map((row) => String(row.id)));
});

const admissionLost = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<boolean, HostedRefusal, SqlClient.SqlClient> {
  if (delta.lost === undefined || rows.length === 0) return false;

  return (yield* withheldKeys(delta.lost(params, syncMovedOf(rows)))).size > 0;
});

const deltaParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  sync: string,
  paged: boolean,
  client: string,
) {
  const delta = query.delta;

  if (delta === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const past = yield* syncIdOf(sync);
  const topics = yield* topicsOf(query, params);
  const reached = delta.reach === undefined ? topics : yield* topicsNamed(delta.reach(params));
  const accounts = new Set(reached.flatMap(([kind, id]) => (kind === TOPIC.ACCOUNT ? [id] : [])));
  const whole = new Set(delta.whole.map((table) => table.name));
  const withheldHealedAt = delta.withheld === undefined ? undefined : yield* WithheldHealedAt;
  let from = past;
  const passed = new Set<string>();

  const looked: Effect.Effect<DeltaStanding, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const reach = {
        tables: query.reads.map((table) => table.name),
        anyTopic: delta.anyTopic.map((table) => table.name),
        topics: reached,
      };

      const fresh = yield* (yield* SyncTail).fresh;
      const tailed = Option.filter(fresh, (view) => from === undefined || tailCovers(view, from));

      const { settled, behind, window } = Option.isSome(tailed)
        ? {
            settled: tailed.value.settled,
            behind: tailed.value.behind,
            window: {
              floor: tailed.value.floor,
              ...syncWindowOf(tailRowsFrom(tailed.value, from ?? tailed.value.settled), reach),
            },
          }
        : yield* hostedStoreOrUnavailable(
            Effect.gen(function* () {
              const standing = Option.isSome(fresh) ? fresh.value : yield* syncStanding();

              const window = yield* readSyncWindow({
                past: from ?? standing.settled,
                settled: standing.settled,
                ...reach,
              });

              return { settled: standing.settled, behind: standing.behind, window };
            }),
          );

      yield* countLook(query.name, Option.isSome(tailed) ? LOOK_KIND.TAILED : LOOK_KIND.FALLBACK);

      const admissionMoved =
        window.rows.some(
          (row) =>
            row.reached &&
            whole.has(row.table) &&
            row.topics.some(([kind, id]) => kind === TOPIC.ACCOUNT && accounts.has(id)),
        ) || (yield* admissionLost(delta, params, window.rows));

      const because = wholeBecause({
        from,
        settled,
        floor: window.floor,
        rows: window.rows.length,
        admissionMoved,
        moved: delta.wholeOnMove && window.rows.some((row) => row.reached),
        withheldHealedAt,
      });

      return { settled, heldBack: behind > 0, window, whole: because !== undefined, because };
    },
  );

  const look: Effect.Effect<DeltaLook<PartOf<Read>>, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const standing = yield* looked;

      if (standing.whole) return { standing, narrowed: Option.none() };

      const narrowed =
        standing.window.rows.length === 0 || delta.wholeOnMove
          ? Option.none()
          : Option.some(yield* narrowedParts<Read>(delta, params, standing.window.rows));

      if (!Option.exists(narrowed, carriesAny)) {
        from = standing.settled;

        for (const txid of standing.window.txids) passed.add(txid);
      }

      return { standing, narrowed };
    },
  );

  const moved = ({ standing, narrowed }: DeltaLook<PartOf<Read>>) =>
    standing.whole || Option.exists(narrowed, carriesAny);

  const { standing, narrowed } =
    past === undefined
      ? yield* look
      : (yield* heldOrStanding(
          look,
          moved,
          topics,
          LIVE_POLL_HOLD.WATCHED_LOOK,
          LIVE_POLL_HOLD.HOLD,
        )).read;

  if (standing.because !== undefined) {
    yield* Effect.annotateCurrentSpan({
      [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: standing.because,
      [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
      [LIVE_ANSWER_ATTRIBUTE.HELD]: past !== undefined,
    });
  }

  const next = String(standing.settled);
  const heldBack = standing.heldBack ? ({ heldBack: true } as const) : undefined;

  if (standing.whole && paged && delta.page !== undefined) {
    return yield* pagedParts(
      delta.page,
      params,
      standing.settled,
      undefined,
      partsReadOf(past === undefined),
    );
  }

  if (standing.whole) {
    const statements = query.statements(params);

    if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

    const read = yield* readParts(
      statements.value,
      (sealer) => sealer.rows,
      partsReadOf(past === undefined),
    );

    return { ...read, queries: syncedParts(read.queries, { next, ...heldBack }, new Map()) };
  }

  const { read, gone } = Option.isSome(narrowed)
    ? narrowed.value
    : delta.wholeOnMove
      ? {
          read: yield* unmovedParts<PartOf<Read>>(EffectRecord.keys(query.declaration.parts)),
          gone: new Map<PartOf<Read>, readonly string[]>(),
        }
      : yield* narrowedParts<Read>(delta, params, standing.window.rows);

  const queries = syncedParts(read.queries, { past: String(past), next, ...heldBack }, gone);

  return {
    ...read,
    queries: wokenBy(queries, [...new Set([...passed, ...standing.window.txids])]),
  };
});

function atSnapshot(at: number): string {
  return `${at}:${at}:`;
}

const pagedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  page: NonNullable<NonNullable<BoundLiveRead<Read>["delta"]>["page"]>,
  params: LiveReadParams<Read>,
  at: number,
  after: readonly string[] | undefined,
  reading: PartsRead,
) {
  const parents = yield* pageParents(page, params, at, after);
  const statements = page.statements(params, { keys: parents.keys, first: after === undefined });

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  const read = yield* readParts(statements.value, (sealer) => sealer.rows, reading);

  const sync = {
    next: String(at),
    ...Option.match(parents.next, { onNone: () => undefined, onSome: (word) => ({ page: word }) }),
  };

  const held = Option.isNone(parents.next) ? { snapshot: atSnapshot(at) } : undefined;

  // SAFETY: every part is kept, each with where it stands beside it.
  const queries = Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(read.queries).map(([part, sealed]) => {
      const { snapshot: _snapshot, ...rows } = sealed;

      return [part, { ...rows, sync, ...held }];
    }),
  ) as Record<PartOf<Read>, SealedLiveQueryWire>;

  return { ...read, queries };
});

const liveDeltaParts = /* @__PURE__ */ Effect.fnUntraced(
  function* <Read extends AnyLiveRead>(
    query: BoundLiveRead<Read>,
    params: LiveReadParams<Read>,
    asked: { readonly sync: string | undefined; readonly page: string | undefined },
    client: string,
  ) {
    const page = query.delta?.page;

    if (asked.page === undefined || asked.page === LIVE_FIRST_PAGE) {
      const paged = asked.page === LIVE_FIRST_PAGE;

      return yield* deltaParts(query, params, asked.sync ?? "", paged, client);
    }

    if (page === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const token = yield* pageTokenOf(asked.page);

    return yield* pagedParts(page, params, token.at, token.after, PARTS_READ.SIDE_BY_SIDE);
  },
  (effect, query) => Effect.withSpan(effect, `web/live/${query.name}`),
);

const sameUser = (input: { readonly [LIVE_USER_QUERY]?: string | undefined }, userId: string) =>
  input[LIVE_USER_QUERY] === userId ? Effect.void : Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

const UNNAMED_CLIENT = "unnamed";

function boundParts<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  bound: LiveReadParams<Read>,
  asked: Readonly<Record<string, string | undefined>>,
  request: Request,
) {
  const { heldOn, olderParts } = read.declaration;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const held = heldOn as readonly PartOf<Read>[] | undefined;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const older = olderParts as readonly PartOf<Read>[] | undefined;
  const sync = asked[LIVE_POLL.SYNC];
  const page = read.delta?.page === undefined ? undefined : asked[LIVE_POLL.PAGE];

  const client = presentedClient(request.headers)?.platform ?? UNNAMED_CLIENT;

  if (read.delta !== undefined && (sync !== undefined || page !== undefined)) {
    return liveDeltaParts(read, bound, { sync, page }, client);
  }

  if (read.cursor !== undefined) {
    return liveCursorParts(read, bound, asked, read.look, read.woken, older);
  }

  const parts = liveQueryParts(read, bound, asked, read.look, held, older);

  if (read.delta === undefined) return parts;

  return Effect.flatMap(
    Effect.option(Effect.tapError(syncStanding(), logStoreFailure)),
    (standing) =>
      Effect.annotateSpans(parts, {
        [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: WHOLE_REASON.ASKED_WITHOUT_SYNC,
        [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
        [LIVE_ANSWER_ATTRIBUTE.HELD]: asked[LIVE_POLL.AFTER] !== undefined,
        ...Option.match(standing, {
          onNone: () => undefined,
          onSome: ({ behind }) => ({ [LIVE_ANSWER_ATTRIBUTE.SETTLED_BEHIND]: behind }),
        }),
      }),
  );
}

function namesTopics<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  asked: Readonly<Record<string, string | undefined>>,
) {
  const page = read.delta?.page === undefined ? undefined : asked[LIVE_POLL.PAGE];

  if (read.delta !== undefined && (asked[LIVE_POLL.SYNC] !== undefined || page !== undefined)) {
    return page === undefined || page === LIVE_FIRST_PAGE;
  }

  return asked[LIVE_POLL.AFTER] !== undefined;
}

function admittedBeside<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  bound: LiveReadParams<Read>,
  asked: Readonly<Record<string, string | undefined>>,
  admittedFirst: boolean,
) {
  if (read.admitTopics === undefined || admittedFirst) return Effect.void;

  return Effect.asVoid(read.admitTopics(bound, asked));
}

function answerBoundRead<Read extends AnyLiveRead>(read: BoundLiveRead<Read>) {
  const answered = Effect.fnUntraced(function* (
    input: LiveReadInput<Read>,
    context: { readonly userId: string; readonly request: Request },
  ) {
    // SAFETY: a read's query names each of its params and its mode's fields under their own keys, as text.
    const asked = input as Readonly<Record<string, string | undefined>>;
    const params: Record<string, string> = {};

    for (const [key, param] of Object.entries(read.declaration.params)) {
      if (param === LIVE_PARAM.USER) {
        yield* sameUser({ [LIVE_USER_QUERY]: asked[key] }, context.userId);
        params[key] = context.userId;
      } else if (param === LIVE_PARAM.ID) {
        params[key] = yield* pathUuid(asked[key] ?? "");
      } else if (param === LIVE_PARAM.OPTIONAL_ID) {
        const named = asked[key];
        params[key] = named === undefined ? "" : yield* pathUuid(named);
      } else if (param !== LIVE_PARAM.SERVED) {
        params[key] = asked[key] ?? "";
      }
    }

    // SAFETY: every param the query names is bound above, and the binding serves the rest (`bindLiveRead` holds it to).
    const served =
      read.serve === undefined
        ? undefined
        : yield* read.serve(params as never, asked, context.request);

    // SAFETY: every param the declaration names is bound above or served, and no other.
    const bound = { ...params, ...served } as LiveReadParams<Read>;

    if (read.admit !== undefined) yield* read.admit(bound, asked);

    const admitted =
      read.admitTopics !== undefined && namesTopics(read, asked)
        ? yield* read.admitTopics(bound, asked)
        : undefined;

    const looked = admitted === undefined ? read : { ...read, topics: () => admitted };
    const parts = Effect.result(boundParts(looked, bound, asked, context.request));

    const [, partsRead] = yield* Effect.all(
      [admittedBeside(read, bound, asked, admitted !== undefined), parts],
      {
        concurrency: 2,
      },
    );

    const sealed = yield* Effect.fromResult(partsRead);

    if (read.answered !== undefined) yield* read.answered(sealed.queries);

    const beside =
      read.beside === undefined
        ? undefined
        : yield* read.beside({ request: context.request, params: bound });

    // SAFETY: the sealed parts are the declaration's, and the fields beside them its `beside`, as its answer names them.
    return { ...sealed, ...beside } as LiveReadAnswer<Read>;
  });

  return function* ({
    input,
    context,
  }: {
    readonly input: LiveReadInput<Read>;
    readonly context: { readonly userId: string; readonly request: Request };
  }) {
    return yield* answered(input, context);
  };
}

export function liveProcedures(
  seams: LiveProcedureSeams,
): ContractedRouter<HostedContract["live"], HostedProcedureContext> {
  const signedIn = hosted.live.use(heldReadMiddleware).use(accountMiddleware(seams.resolveUserId));
  const answerWorkspaces = answerBoundRead(workspacesRead);

  return {
    inbox: signedIn.inbox.effect(answerBoundRead(accountInboxRead)),
    inboxItems: signedIn.inboxItems.effect(answerBoundRead(inboxItemsRead)),
    inboxOlder: signedIn.inboxOlder.effect(answerBoundRead(inboxOlderRead)),
    inboxSearch: signedIn.inboxSearch.effect(answerBoundRead(inboxSearchRead)),
    messageSearch: signedIn.messageSearch.effect(answerBoundRead(messageSearchRead)),
    inboxThread: signedIn.inboxThread.effect(answerBoundRead(inboxThreadRead)),
    tasks: signedIn.tasks.effect(answerBoundRead(tasksRead)),
    taskRows: signedIn.taskRows.effect(answerBoundRead(taskRowsRead)),
    taskSearch: signedIn.taskSearch.effect(answerBoundRead(taskSearchRead)),
    taskPage: signedIn.taskPage.effect(answerBoundRead(taskPageRead)),
    taskRelations: signedIn.taskRelations.effect(answerBoundRead(taskRelationsRead)),
    personPage: signedIn.personPage.effect(answerBoundRead(personPageRead)),
    automations: signedIn.automations.effect(answerBoundRead(automationsRead)),
    automationWorkspaceRuns: signedIn.automationWorkspaceRuns.effect(
      answerBoundRead(automationWorkspaceRunsRead),
    ),
    automationRuns: signedIn.automationRuns.effect(answerBoundRead(automationRunsRead)),
    taskRecord: signedIn.taskRecord.effect(answerBoundRead(taskRecordRead)),
    taskPages: signedIn.taskPages.effect(answerBoundRead(taskPagesRead)),
    agentPages: signedIn.agentPages.effect(answerBoundRead(agentPagesRead)),
    agentOrigin: signedIn.agentOrigin.effect(answerBoundRead(agentOriginRead)),
    agentSuggestion: signedIn.agentSuggestion.effect(answerBoundRead(agentSuggestionRead)),
    taskHistory: signedIn.taskHistory.effect(answerBoundRead(taskHistoryRead)),
    taskComments: signedIn.taskComments.effect(answerBoundRead(taskCommentsRead)),
    mediaComments: signedIn.mediaComments.effect(answerBoundRead(mediaCommentsRead)),
    pageComments: signedIn.pageComments.effect(answerBoundRead(pageCommentsRead)),
    managerChat: signedIn.managerChat.effect(answerBoundRead(managerChatRead)),
    managerChatThread: signedIn.managerChatThread.effect(answerBoundRead(managerChatThreadRead)),
    managerChatPins: signedIn.managerChatPins.effect(answerBoundRead(managerChatPinsRead)),
    managerThreads: signedIn.managerThreads.effect(answerBoundRead(managerThreadsRead)),
    messages: signedIn.messages.effect(answerBoundRead(messagesRead)),
    managerThreadRows: signedIn.managerThreadRows.effect(answerBoundRead(managerThreadRowsRead)),
    managerChatPinRows: signedIn.managerChatPinRows.effect(answerBoundRead(managerChatPinRowsRead)),
    agentFollowers: signedIn.agentFollowers.effect(answerBoundRead(agentFollowersRead)),
    taskBrowserTabs: signedIn.taskBrowserTabs.effect(answerBoundRead(taskBrowserTabsRead)),
    agentBrowserTabs: signedIn.agentBrowserTabs.effect(answerBoundRead(agentBrowserTabsRead)),
    macCommands: signedIn.macCommands.effect(answerBoundRead(machineCommandsRead)),
    agentTranscript: signedIn.agentTranscript.effect(answerBoundRead(agentTranscriptRead)),
    taskInbox: signedIn.taskInbox.effect(answerBoundRead(taskInboxRead)),
    sidebar: signedIn.sidebar.effect(answerBoundRead(sidebarRead)),

    workspaces: signedIn.workspaces.effect(function* (asked) {
      yield* sameUser(asked.input, asked.context.userId);
      yield* pluginWriteOrUnavailable(
        ensurePersonalWorkspace(asked.context.userId, seams.workspaces),
      );
      yield* afterResponse(
        "Chiefs of Staff as the workspaces are read",
        chiefsOfStaffEnsured(asked.context.userId),
      );

      return yield* answerWorkspaces(asked);
    }),

    workspaceMembers: signedIn.workspaceMembers.effect(answerBoundRead(workspaceMembersRead)),

    workspaceInvitations: signedIn.workspaceInvitations.effect(
      answerBoundRead(workspaceInvitationsRead),
    ),

    hosts: signedIn.hosts.effect(answerBoundRead(hostsRead)),
    machines: signedIn.machines.effect(answerBoundRead(machinesRead)),
    machineAsks: signedIn.machineAsks.effect(answerBoundRead(machineAsksRead)),
    viewChoices: signedIn.viewChoices.effect(answerBoundRead(viewChoicesRead)),
    later: signedIn.later.effect(answerBoundRead(laterRead)),
    composerDrafts: signedIn.composerDrafts.effect(answerBoundRead(composerDraftsRead)),
    workspaceMemories: signedIn.workspaceMemories.effect(answerBoundRead(workspaceMemoriesRead)),
    installedSkills: signedIn.installedSkills.effect(answerBoundRead(installedSkillsRead)),

    workspaceIntegrations: signedIn.workspaceIntegrations.effect(
      answerBoundRead(workspaceIntegrationsRead),
    ),

    workspaceSandboxMoved: signedIn.workspaceSandboxMoved.effect(
      answerBoundRead(workspaceSandboxMovedRead),
    ),

    workspaceEnvironment: signedIn.workspaceEnvironment.effect(
      answerBoundRead(workspaceEnvironmentRead),
    ),

    pullRequestChapters: signedIn.pullRequestChapters.effect(
      answerBoundRead(pullRequestChaptersRead),
    ),
    repositoryPullRequestChapters: signedIn.repositoryPullRequestChapters.effect(
      answerBoundRead(repositoryPullRequestChaptersRead),
    ),
    repositoryPullRequestMoved: signedIn.repositoryPullRequestMoved.effect(
      answerBoundRead(repositoryPullRequestMovedRead),
    ),
    integrationStatuses: signedIn.integrationStatuses.effect(
      answerBoundRead(integrationStatusesRead),
    ),

    accountPreferences: signedIn.accountPreferences.effect(answerBoundRead(accountPreferencesRead)),
  };
}
