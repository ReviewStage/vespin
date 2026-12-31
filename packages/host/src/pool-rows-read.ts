import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { PagePlace } from "@repo/features/page-wire";
import type { Task } from "@repo/features/task-wire";
import {
  type EntityPool,
  ephemeral,
  NOT_KEPT,
  ROW_GONE,
  type RowCollection,
  type RowKind,
  type RowWindow,
  rowOf,
} from "@repo/sync";
import {
  and,
  createLiveQueryCollection,
  eq,
  type IR,
  isUndefined,
  not,
  or,
  type Ref,
} from "@tanstack/db";
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Equal,
  MutableHashMap,
  Option,
  type Scope,
} from "effect";
import {
  type AppPoolRows,
  type AppPoolThreads,
  type AppPoolTurns,
  NO_KEYS_HELD,
  OWN_TRANSCRIPT,
} from "./app-state.js";
import { COMMENT_THREAD, type CommentThreadRow } from "./description-comment-reads.js";
import { DESCRIPTION_DRAFT, type DescriptionDraft } from "./description-drafts.js";
import { INBOX_THREAD, type PlacedInboxRow } from "./inbox-collections.js";
import { INBOX_MESSAGE, type ThreadMessage } from "./inbox-messages.js";
import { inboxRowAttends } from "./inbox-rows.js";
import {
  type HeldAnswers,
  type HeldRows,
  type HeldSlice,
  heldSlice,
  type KeptRead,
} from "./live-collection.js";
import type { ManagerThreadsPool } from "./manager-threads-pool.js";
import { followMessageQuotes, type MessageQuotesDependencies } from "./message-quotes-read.js";
import { inputYielded, MESSAGE, type MessagesPool, type PooledMessage } from "./messages-pool.js";
import type { OutboxLanded, OutboxShown } from "./outbox-landed.js";
import { PAGE, type PooledPage } from "./pages-kept.js";
import {
  POOL_INDEX,
  POOL_KIND,
  type PoolKind,
  type PoolKindIndex,
  type PoolKindRows,
  type PoolRow,
  type PoolRowsFollow,
  type PoolRowsKey,
  type PoolThreadKey,
  type PoolTurnsFollow,
  type PoolTurnsKey,
  quotesHolderOf,
  UNSEQUENCED,
} from "./pool-rows.js";
import { rowsNow } from "./pooled-kept.js";
import { type PooledRevisions, REVISION } from "./revisions-kept.js";
import { TASK_RECORD } from "./task-record-kept.js";
import { TRANSCRIPT_HEAD, type TranscriptHeadRow, type TurnsPool } from "./turns-pool.js";

type RowRefs = Readonly<Record<string, Ref<unknown>>>;

interface Chosen<Row extends object> {
  readonly window?: RowWindow<keyof Row & string>["where"];
  readonly where?: (row: RowRefs) => IR.BasicExpression<boolean>;
  readonly matches: (row: Row) => boolean;
}

interface PoolKindDeclaration<Row extends object, Index extends string> {
  readonly kind: RowKind<Row, never>;
  readonly indexes: { readonly [Each in Index]: (value: string) => Chosen<Row> };
}

function fieldOf(row: RowRefs, field: string): Ref<unknown> | undefined {
  return row[field];
}

function windowOn<Row extends object>(field: keyof Row & string, value: string) {
  // SAFETY: the one field named is a field of the row.
  return { [field]: value } as RowWindow<keyof Row & string>["where"];
}

function fieldIs<Row extends object>(field: keyof Row & string) {
  return (value: string): Chosen<Row> => ({
    window: windowOn<Row>(field, value),
    where: (row) => eq(fieldOf(row, field), value),
    matches: (row) => row[field] === value,
  });
}

const attended: Chosen<PlacedInboxRow> = {
  where: (row) =>
    or(
      eq(fieldOf(row, "status"), INBOX_STATUS.OPEN),
      eq(fieldOf(row, "unread"), true),
      not(isUndefined(fieldOf(row, "remindAt"))),
    ),
  matches: inboxRowAttends,
};

function descriptionThreadsOf(taskId: string): Chosen<CommentThreadRow> {
  return {
    window: { taskId },
    where: (row) => and(eq(fieldOf(row, "taskId"), taskId), isUndefined(fieldOf(row, "page"))),
    matches: (row) => row.taskId === taskId && row.page === undefined,
  };
}

interface PageRef {
  readonly id: string;
}

function pageThreadsOf(pageId: string): Chosen<CommentThreadRow> {
  return {
    where: (row) => {
      // SAFETY: a comment thread's `page` is a `descriptionCommentPageSchema`, whose `id` is a string.
      const page = fieldOf(row, "page") as Ref<PageRef>;

      return eq(page.id, pageId);
    },
    matches: (row) => row.page?.id === pageId,
  };
}

const UNSENT_INBOX: Chosen<PooledMessage> = {
  where: (row) => eq(fieldOf(row, "seq"), UNSEQUENCED),
  matches: (row) => row.seq === UNSEQUENCED && row.itemId !== null,
};

const OUTBOX: PoolKindDeclaration<PooledMessage, typeof POOL_INDEX.OUTBOX> = {
  kind: MESSAGE,
  indexes: { [POOL_INDEX.OUTBOX]: () => UNSENT_INBOX },
};

const EVERY_UNSENT: OutboxShown = { shown: (rows) => rows, heard: () => () => undefined };

const EVERY_ROW: Chosen<PlacedInboxRow> = { matches: () => true };

const ACCOUNT_WIDE: ReadonlySet<string> = new Set([POOL_INDEX.ATTENTION, POOL_INDEX.WHOLE]);

const POOL_KINDS = {
  [POOL_KIND.INBOX_THREAD]: {
    kind: INBOX_THREAD,
    indexes: {
      [POOL_INDEX.AGENT]: fieldIs<PlacedInboxRow>("agentId"),
      [POOL_INDEX.TASK]: fieldIs<PlacedInboxRow>("taskId"),
      [POOL_INDEX.ATTENTION]: () => attended,
      [POOL_INDEX.WHOLE]: () => EVERY_ROW,
    },
  },
  [POOL_KIND.INBOX_MESSAGE]: {
    kind: INBOX_MESSAGE,
    indexes: { [POOL_INDEX.THREAD]: fieldIs<ThreadMessage>("threadId") },
  },
  [POOL_KIND.DESCRIPTION_DRAFT]: {
    kind: DESCRIPTION_DRAFT,
    indexes: {
      [POOL_INDEX.TASK]: fieldIs<DescriptionDraft>("id"),
      [POOL_INDEX.WHOLE]: () => ({ matches: () => true }),
    },
  },
  [POOL_KIND.TRANSCRIPT_HEAD]: {
    kind: TRANSCRIPT_HEAD,
    indexes: { [POOL_INDEX.AGENT]: fieldIs<TranscriptHeadRow>("id") },
  },
  [POOL_KIND.TASK_RECORD]: {
    kind: TASK_RECORD,
    indexes: { [POOL_INDEX.TASK]: fieldIs<Task>("id") },
  },
  [POOL_KIND.COMMENT_THREAD]: {
    kind: COMMENT_THREAD,
    indexes: { [POOL_INDEX.TASK]: descriptionThreadsOf, [POOL_INDEX.PAGE]: pageThreadsOf },
  },
  [POOL_KIND.PAGE]: {
    kind: PAGE,
    indexes: {
      [POOL_INDEX.TASK]: fieldIs<PooledPage>("taskId"),
      [POOL_INDEX.AGENT]: fieldIs<PooledPage>("agentId"),
    },
  },
  [POOL_KIND.REVISION]: {
    kind: REVISION,
    indexes: { [POOL_INDEX.TASK]: fieldIs<PooledRevisions>("id") },
  },
} as const satisfies {
  readonly [Kind in Exclude<
    PoolKind,
    | typeof POOL_KIND.MESSAGE
    | typeof POOL_KIND.TURN
    | typeof POOL_KIND.MANAGER_THREAD
    | typeof POOL_KIND.MESSAGE_QUOTES
  >]: PoolKindDeclaration<PoolKindRows[Kind], PoolKindIndex<Kind>>;
};

const REREAD = { FIRST: Duration.seconds(1), MOST: Duration.minutes(1) } as const;

const POOL_ROWS_UNREAD: FailureFacts = {
  _tag: FAILURE_FACT.LIVE_BROKEN,
  reason: "The rows kept on this device could not be read",
};

function indexed<Row extends object>(collection: RowCollection<Row, string>, chosen: Chosen<Row>) {
  return createLiveQueryCollection({
    query: (q) => {
      const from = q.from({ row: collection });
      const { where } = chosen;

      return where === undefined ? from : from.where(({ row }) => where(row));
    },
    startSync: true,
    gcTime: 0,
  });
}

function laidRows<Row extends object>(
  kind: RowKind<Row, never>,
  kept: readonly Row[],
  pending: ReadonlyMap<string, Row | typeof ROW_GONE>,
  chosen: Chosen<Row>,
): readonly Row[] {
  const matches = (row: Row | typeof ROW_GONE | undefined): row is Row =>
    row !== undefined && row !== ROW_GONE && chosen.matches(row);

  if (pending.size === 0) return kept.map((row) => rowOf<Row, Row>(row));
  const placed = new Set<string>();
  const laid: Row[] = [];

  for (const row of kept) {
    const key = kind.key(row);
    const drawn = pending.has(key) ? pending.get(key) : row;
    placed.add(key);

    if (matches(drawn)) laid.push(drawn);
  }

  for (const [key, drawn] of pending) {
    if (!placed.has(key) && matches(drawn)) laid.push(drawn);
  }

  return laid.map((row) => rowOf<Row, Row>(row));
}

function rereadAfter(failures: number): Duration.Duration {
  return Duration.min(Duration.times(REREAD.FIRST, 2 ** failures), REREAD.MOST);
}

function sameRows<Row>(before: readonly Row[] | undefined, after: readonly Row[]): boolean {
  return (
    before !== undefined &&
    before.length === after.length &&
    before.every((row, at) => Equal.equals(row, after[at]))
  );
}

function followedOnce<Row extends object>(
  pool: EntityPool,
  declared: PoolKindDeclaration<Row, string>,
  chosen: Chosen<Row>,
  answered: (rows: readonly Row[]) => void,
  heard?: (moved: () => void) => () => void,
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      const collection = yield* pool.collection(declared.kind);

      const query = yield* Effect.acquireRelease(
        Effect.sync(() => indexed(collection, chosen)),
        (made) => Effect.promise(() => made.cleanup()),
      );

      const moved = yield* Deferred.make<void>();
      let read = false;

      const lay = () => {
        if (!read) return;
        const standing = pool.standing(declared.kind);

        if (standing?.collection !== collection) {
          Deferred.doneUnsafe(moved, Effect.void);

          return;
        }

        answered(laidRows(declared.kind, query.toArray, standing.pending, chosen));
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => query.subscribeChanges(lay, { includeInitialState: false })),
        (subscription) => Effect.sync(() => subscription.unsubscribe()),
      );
      yield* Effect.acquireRelease(
        Effect.sync(() => pool.watch(lay)),
        (stop) => Effect.sync(stop),
      );

      if (heard !== undefined) {
        yield* Effect.acquireRelease(
          Effect.sync(() => heard(lay)),
          (stop) => Effect.sync(stop),
        );
      }

      yield* Effect.promise(() => query.preload());
      read = true;
      lay();
      yield* Deferred.await(moved);
    }),
  );
}

function chosenNow<Row extends object>(
  pool: EntityPool,
  { kind }: PoolKindDeclaration<Row, string>,
  chosen: Chosen<Row>,
): Effect.Effect<readonly Row[] | undefined> {
  const { window } = chosen;

  if (window === undefined) return Effect.undefined;

  return Effect.andThen(
    Effect.suspend(() => pool.collection(kind)),
    Effect.map(rowsNow(pool, kind, { where: window }), (rows) => {
      const pending = pool.standing(kind)?.pending;

      return rows === undefined || pending === undefined
        ? undefined
        : laidRows(kind, rows.filter(chosen.matches), pending, chosen);
    }),
  );
}

function followedOf<Row extends PoolRow>(
  read: (answered: (rows: readonly Row[], painted?: boolean) => void) => Effect.Effect<void>,
  answers: HeldAnswers<readonly PoolRow[]>,
  now: Effect.Effect<readonly Row[] | undefined> = Effect.undefined,
): Effect.Effect<void> {
  let last: readonly Row[] | undefined;
  let lastPainted = false;

  const answered = (rows: readonly Row[], painted = false) => {
    if (painted === lastPainted && sameRows(last, rows)) return;
    last = rows;
    lastPainted = painted;

    if (painted) answers.painted(rows);
    else answers.answered(rows);
  };

  const failed = (cause: Cause.Cause<unknown>) =>
    Effect.andThen(
      Effect.logWarning("Pool rows could not be read", cause),
      Effect.sync(() => {
        last = undefined;
        answers.refused(POOL_ROWS_UNREAD);
      }),
    );

  const paintedNow = Effect.suspend(() =>
    answers.rows() !== undefined
      ? Effect.void
      : Effect.flatMap(now, (rows) => {
          if (rows === undefined || rows.length === 0) return Effect.void;
          answered(rows, true);

          return Effect.promise(inputYielded);
        }),
  );

  const following = (attempt: Effect.Effect<void>, failures: number): Effect.Effect<void> =>
    attempt.pipe(
      Effect.as(true),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.as(failed(cause), false),
      ),
      Effect.flatMap((wasRead) =>
        wasRead
          ? following(read(answered), 0)
          : Effect.andThen(
              Effect.sleep(rereadAfter(failures)),
              following(read(answered), failures + 1),
            ),
      ),
    );

  return following(Effect.andThen(paintedNow, read(answered)), 0);
}

function indexedOf<Row extends PoolRow, Index extends string>(
  pool: EntityPool,
  declared: PoolKindDeclaration<Row, Index>,
  index: Index,
  value: string,
  answers: HeldAnswers<readonly PoolRow[]>,
): Effect.Effect<void> {
  const chosen = declared.indexes[index](value);

  return followedOf<Row>(
    (answered) => followedOnce(pool, declared, chosen, answered),
    answers,
    chosenNow(pool, declared, chosen),
  );
}

function headsOf(
  pool: EntityPool,
  turns: TurnsPool,
  agentId: string,
  answers: HeldAnswers<readonly PoolRow[]>,
): Effect.Effect<void> {
  const declared = POOL_KINDS[POOL_KIND.TRANSCRIPT_HEAD];
  const chosen = declared.indexes[POOL_INDEX.AGENT](agentId);

  return followedOf<TranscriptHeadRow>(
    (answered) => Effect.andThen(turns.headsStood, followedOnce(pool, declared, chosen, answered)),
    answers,
    Effect.andThen(turns.headsStood, chosenNow(pool, declared, chosen)),
  );
}

function someRows(
  now: Effect.Effect<readonly PoolRow[] | undefined> | undefined,
): Effect.Effect<readonly PoolRow[] | undefined> | undefined {
  return now && Effect.map(now, (rows) => (rows?.length === 0 ? undefined : rows));
}

function heldBeside(
  held: Effect.Effect<void, never, Scope.Scope> | undefined,
  read: Effect.Effect<void>,
): Effect.Effect<void> {
  return Effect.scoped(Effect.andThen(Effect.forkScoped(held ?? Effect.void), read));
}

function followed(
  dependencies: PoolRowsDependencies,
  key: PoolRowsKey,
  answers: HeldAnswers<readonly PoolRow[]>,
  shows: number | undefined,
): Effect.Effect<void> {
  const { pool, messages, turns, threads } = dependencies;

  switch (key.kind) {
    case POOL_KIND.INBOX_THREAD:
      return ACCOUNT_WIDE.has(key.index) && key.value !== dependencies.accountId()
        ? Effect.sync(() => answers.answered([]))
        : indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers);
    case POOL_KIND.INBOX_MESSAGE:
      return indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers);
    case POOL_KIND.DESCRIPTION_DRAFT:
      return indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers);
    case POOL_KIND.TRANSCRIPT_HEAD:
      return turns === undefined
        ? Effect.sync(() => answers.answered([]))
        : headsOf(pool, turns, key.value, answers);
    case POOL_KIND.TASK_RECORD:
      return heldBeside(
        dependencies.tasksHeld?.task(key.value),
        indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers),
      );
    case POOL_KIND.COMMENT_THREAD:
      return heldBeside(
        key.index === POOL_INDEX.TASK ? dependencies.tasksHeld?.comments(key.value) : undefined,
        indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers),
      );
    case POOL_KIND.REVISION:
      return heldBeside(
        dependencies.tasksHeld?.history(key.value),
        indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers),
      );
    case POOL_KIND.PAGE:
      return heldBeside(
        dependencies.tasksHeld?.pages(
          key.index === POOL_INDEX.TASK ? { taskId: key.value } : { agentId: key.value },
        ),
        indexedOf(pool, POOL_KINDS[key.kind], key.index, key.value, answers),
      );
    case POOL_KIND.MESSAGE:
      if (key.index === POOL_INDEX.OUTBOX) {
        return key.value === dependencies.accountId()
          ? Effect.scoped(
              Effect.flatMap(
                dependencies.outbox?.follow ?? Effect.succeed(EVERY_UNSENT),
                (outbox) =>
                  followedOf<PooledMessage>(
                    (answered) =>
                      Effect.andThen(
                        messages?.stood ?? Effect.void,
                        followedOnce(
                          pool,
                          OUTBOX,
                          UNSENT_INBOX,
                          (rows) => answered(outbox.shown(rows.filter(UNSENT_INBOX.matches))),
                          outbox.heard,
                        ),
                      ),
                    answers,
                  ),
              ),
            )
          : Effect.sync(() => answers.answered([]));
      }

      return messages === undefined
        ? Effect.sync(() => answers.answered([]))
        : heldBeside(
            key.index === POOL_INDEX.CHAT ? dependencies.repliesHeld?.(key.value) : undefined,
            followedOf(
              (answered) => messages.drawn(key.index, key.value, answered, shows),
              answers,
              key.index === POOL_INDEX.CHAT
                ? messages.now({ agentId: key.value }, shows)
                : Effect.undefined,
            ),
          );
    case POOL_KIND.MANAGER_THREAD:
      return threads === undefined || key.value !== dependencies.accountId()
        ? Effect.sync(() => answers.answered([]))
        : followedOf((answered) => threads.drawn(answered, shows), answers);
    case POOL_KIND.MESSAGE_QUOTES:
      return dependencies.quotes === undefined
        ? Effect.sync(() => answers.answered([]))
        : followMessageQuotes(dependencies.quotes, quotesHolderOf(key.value), answers);
  }
}

export interface TasksHeld {
  readonly task: (taskId: string) => Effect.Effect<void, never, Scope.Scope>;
  readonly comments: (taskId: string) => Effect.Effect<void, never, Scope.Scope>;
  readonly pages: (place: PagePlace) => Effect.Effect<void, never, Scope.Scope>;
  readonly history: (taskId: string) => Effect.Effect<void, never, Scope.Scope>;
}

export interface PoolRowsDependencies {
  readonly pool: EntityPool;
  readonly messages?: MessagesPool | undefined;
  readonly turns?: TurnsPool | undefined;
  readonly threads?: ManagerThreadsPool | undefined;
  readonly tasksHeld?: TasksHeld | undefined;
  readonly repliesHeld?: HeldPoolThreads["repliesHeld"] | undefined;
  readonly outbox?: OutboxLanded | undefined;
  readonly quotes?: MessageQuotesDependencies | undefined;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppPoolRows) => void;
}

function keyOf(follow: PoolRowsFollow): PoolRowsKey {
  switch (follow.kind) {
    case POOL_KIND.MESSAGE:
      return { kind: follow.kind, index: follow.index, value: follow.value };
    case POOL_KIND.MANAGER_THREAD:
      return { kind: follow.kind, index: follow.index, value: follow.value };
    default:
      return follow;
  }
}

function shownBy(follow: PoolRowsFollow): number | undefined {
  return "shows" in follow ? follow.shows : undefined;
}

type ShownSlice<Key, Follow> = Omit<HeldSlice<Key>, "hold" | "retry"> & {
  readonly now: (follow: Follow) => KeptRead;
  readonly hold: (follow: Follow) => Effect.Effect<void, never, Scope.Scope>;
  readonly retry: (follow: Follow) => Effect.Effect<void>;
};

function shownSlice<Key, Follow>(
  slice: HeldSlice<Key> & Pick<HeldRows<Key, unknown>, "now">,
  shown: MutableHashMap.MutableHashMap<Key, number>,
  keyOfFollow: (follow: Follow) => Key,
  shows: (follow: Follow) => number | undefined,
): ShownSlice<Key, Follow> {
  const opened = (key: Key, rows: number | undefined) => {
    if (slice.held(key)) return;

    if (rows === undefined) MutableHashMap.remove(shown, key);
    else MutableHashMap.set(shown, key, rows);
  };

  const hold = (follow: Follow) => {
    const key = keyOfFollow(follow);

    return Effect.andThen(
      Effect.acquireRelease(
        Effect.sync(() => opened(key, shows(follow))),
        () =>
          Effect.sync(() => {
            if (!slice.held(key)) MutableHashMap.remove(shown, key);
          }),
      ),
      slice.hold(key),
    );
  };

  return {
    ...slice,
    hold,
    now: (follow) => slice.now(keyOfFollow(follow)),
    retry: (follow) => slice.retry(keyOfFollow(follow)),
  };
}

export function heldPoolRows(
  dependencies: PoolRowsDependencies,
): Effect.Effect<ShownSlice<PoolRowsKey, PoolRowsFollow>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const shown = MutableHashMap.empty<PoolRowsKey, number>();

    const slice = yield* heldSlice<typeof LIVE_READ.POOL_ROWS, PoolRowsKey>({
      slice: LIVE_READ.POOL_ROWS,
      empty: NO_KEYS_HELD,
      path: (key) => [key.kind, key.index, key.value],
      gate: dependencies.gate,
      follow: (key, answers) =>
        followed(dependencies, key, answers, Option.getOrUndefined(MutableHashMap.get(shown, key))),
      tell: dependencies.tell,
      pause: true,
      kept: ephemeral(NOT_KEPT.POOL),
      now: (key) =>
        key.kind === POOL_KIND.MESSAGE && key.index === POOL_INDEX.CHAT
          ? someRows(dependencies.messages?.now({ agentId: key.value }))
          : undefined,
    });

    return shownSlice(slice, shown, keyOf, shownBy);
  });
}

export interface PoolThreadsDependencies {
  readonly messages?: MessagesPool | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppPoolThreads) => void;
}

export interface HeldPoolThreads extends HeldSlice<PoolThreadKey> {
  readonly now: (key: PoolThreadKey) => KeptRead;
  readonly repliesHeld: (agentId: string) => Effect.Effect<void, never, Scope.Scope>;
}

const CHATS_REPLIED = 8;

type ThreadsOfChat = AppPoolThreads[string];

function threadsLaid(
  before: ThreadsOfChat,
  threads: ReadonlyMap<string, readonly PooledMessage[]>,
): ThreadsOfChat {
  return Object.fromEntries(
    [...threads].map(([root, rows]) => {
      const held = before[root];

      return [root, held !== undefined && sameRows(held.rows, rows) ? held : { rows, kept: true }];
    }),
  );
}

function threadsOver(
  replied: AppPoolThreads,
  held: AppPoolThreads,
  followed: (thread: PoolThreadKey) => boolean,
): AppPoolThreads {
  const over = Object.entries(held).map(([agentId, threads]) => {
    const read = Object.entries(threads).filter(
      ([root, { rows }]) =>
        replied[agentId]?.[root] === undefined ||
        (rows !== undefined && followed({ agentId, root })),
    );

    return [agentId, { ...replied[agentId], ...Object.fromEntries(read) }] as const;
  });

  return { ...replied, ...Object.fromEntries(over) };
}

export function heldPoolThreads(
  dependencies: PoolThreadsDependencies,
): Effect.Effect<HeldPoolThreads, never, Scope.Scope> {
  const { messages } = dependencies;

  return Effect.gen(function* () {
    let held: AppPoolThreads = NO_KEYS_HELD;
    let replied: AppPoolThreads = NO_KEYS_HELD;

    const slice = yield* heldSlice<typeof LIVE_READ.POOL_THREAD, PoolThreadKey>({
      slice: LIVE_READ.POOL_THREAD,
      empty: NO_KEYS_HELD,
      path: (key) => [key.agentId, key.root],
      gate: dependencies.gate,
      follow: (key, answers) =>
        messages === undefined
          ? Effect.sync(() => answers.answered([]))
          : followedOf(
              (answered) => messages.drawnThread(key, answered),
              answers,
              messages.now(key),
            ),
      tell: (threads) => {
        held = threads;
        dependencies.tell(threadsOver(replied, held, slice.held));
      },
      pause: true,
      kept: ephemeral(NOT_KEPT.POOL),
      now: (key) => someRows(messages?.now(key)),
    });

    const lay = (agentId: string, threads: ReadonlyMap<string, readonly PooledMessage[]>) => {
      const { [agentId]: before = {}, ...others } = replied;
      const laid = threadsLaid(before, threads);
      const roots = Object.keys(laid);

      const same =
        roots.length === Object.keys(before).length &&
        roots.every((root) => laid[root] === before[root]);

      if (same) return;

      replied = Object.fromEntries(
        [...Object.entries(others), [agentId, laid] as const].slice(-CHATS_REPLIED),
      );
      dependencies.tell(threadsOver(replied, held, slice.held));
    };

    return {
      ...slice,
      repliesHeld: (agentId) =>
        messages === undefined
          ? Effect.void
          : Effect.forever(messages.drawnReplies(agentId, (threads) => lay(agentId, threads))),
      end: Effect.suspend(() => {
        replied = NO_KEYS_HELD;

        return slice.end;
      }),
    };
  });
}

export interface PoolTurnsDependencies {
  readonly turns?: TurnsPool | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppPoolTurns) => void;
}

function turnsKeyOf({ agentId, call }: PoolTurnsFollow): PoolTurnsKey {
  return call === undefined ? { agentId } : { agentId, call };
}

export function heldPoolTurns(
  dependencies: PoolTurnsDependencies,
): Effect.Effect<ShownSlice<PoolTurnsKey, PoolTurnsFollow>, never, Scope.Scope> {
  const { turns } = dependencies;

  return Effect.gen(function* () {
    const shown = MutableHashMap.empty<PoolTurnsKey, number>();

    const slice = yield* heldSlice<typeof LIVE_READ.POOL_TURNS, PoolTurnsKey>({
      slice: LIVE_READ.POOL_TURNS,
      empty: NO_KEYS_HELD,
      path: (key) => [key.agentId, key.call ?? OWN_TRANSCRIPT],
      gate: dependencies.gate,
      follow: (key, answers) =>
        turns === undefined
          ? Effect.sync(() => answers.answered([]))
          : followedOf(
              (answered) =>
                turns.drawn(
                  { agentId: key.agentId, callId: key.call },
                  answered,
                  Option.getOrUndefined(MutableHashMap.get(shown, key)),
                ),
              answers,
              turns.now(
                { agentId: key.agentId, callId: key.call },
                Option.getOrUndefined(MutableHashMap.get(shown, key)),
              ),
            ),
      tell: dependencies.tell,
      pause: true,
      kept: ephemeral(NOT_KEPT.POOL),
    });

    return shownSlice(slice, shown, turnsKeyOf, (follow: PoolTurnsFollow) => follow.shows);
  });
}
