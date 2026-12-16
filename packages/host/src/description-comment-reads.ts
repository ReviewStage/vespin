import { TASK_COMMENTS_READ, threadsOfLiveRows } from "@repo/features/description-comment-live";
import {
  type DescriptionCommentThread,
  descriptionCommentThreadSchema,
} from "@repo/features/description-comment-wire";
import { refusedFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  COMMENT_SUBJECT,
  TASK_CALL_FAILURE,
  type TasksCommentsFollow,
} from "@repo/features/tasks-view";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
  readByField,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Data, Effect, MutableHashMap, Option, Order, Schema } from "effect";
import { type AppDescriptionComments, NO_DESCRIPTION_COMMENTS } from "./app-state.js";
import {
  type HeldKeeping,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  firstRead,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
  type TxWait,
} from "./live-follow.js";
import { pooledSets, preloadedRows, switchedKept } from "./pooled-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

export type CommentThreadRow = DescriptionCommentThread & { readonly taskId?: string };

const WARMED_TASK = "";

function taskThreadsWindow(collection: RowCollection<CommentThreadRow, string>, taskId: string) {
  return createLiveQueryCollection({
    query: (q) => q.from({ thread: collection }).where(({ thread }) => eq(thread.taskId, taskId)),
    startSync: true,
    gcTime: 0,
  });
}

export const COMMENT_THREAD: RowKind<CommentThreadRow, FieldChange<CommentThreadRow>> = {
  ...fieldKind((row: CommentThreadRow) => row.id),
  stored: SWITCHED_STORED.COMMENT_THREAD,
  byKeys: readByField<CommentThreadRow>("id"),
  indexed: [{ field: (row) => row.taskId }, { field: (row) => row.page?.id, later: true }],
  first: (rows) => taskThreadsWindow(rows, WARMED_TASK),
};

const isCommentThreadRow = Schema.is(
  Schema.Struct({
    ...descriptionCommentThreadSchema.fields,
    taskId: Schema.optionalKey(Schema.String),
  }),
);

const OLDEST_FIRST: Order.Order<CommentThreadRow> = Order.combine(
  Order.mapInput(Order.Number, (row: CommentThreadRow) => row.createdAt),
  Order.mapInput(Order.String, (row: CommentThreadRow) => row.id),
);

export class CommentSubjectKey extends Data.Class<{
  readonly taskId: string | undefined;
  readonly pageId: string | undefined;
  readonly mediaId?: string | undefined;
}> {}

export function commentSubjectOf(follow: TasksCommentsFollow): CommentSubjectKey {
  return new CommentSubjectKey({
    taskId: follow.taskId,
    pageId: follow.pageId,
    mediaId: follow.mediaId,
  });
}

export function ownsCommentThread(subject: CommentSubjectKey, row: CommentThreadRow): boolean {
  if (subject.pageId === undefined && subject.mediaId !== undefined) {
    return row.page === undefined && row.media?.id === subject.mediaId;
  }

  return (
    row.taskId === subject.taskId &&
    row.page?.id === subject.pageId &&
    row.media?.id === subject.mediaId
  );
}

function homedRow(subject: CommentSubjectKey, thread: DescriptionCommentThread): CommentThreadRow {
  return subject.taskId === undefined ? thread : { ...thread, taskId: subject.taskId };
}

function followOf(subject: CommentSubjectKey): TasksCommentsFollow {
  return {
    ...(subject.taskId === undefined ? undefined : { taskId: subject.taskId }),
    ...(subject.pageId === undefined ? undefined : { pageId: subject.pageId }),
    ...(subject.mediaId === undefined ? undefined : { mediaId: subject.mediaId }),
  };
}

function drawnThread({ taskId: _taskId, ...thread }: CommentThreadRow): DescriptionCommentThread {
  return thread;
}

export interface DescriptionCommentReadsDependencies {
  readonly pool: EntityPool;
  readonly seal: (
    subject: TasksCommentsFollow,
    userId: string,
    poll: boolean,
    after?: string,
    sync?: string,
  ) => Effect.Effect<SealedRead<CommentPart> | LiveFailure>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppDescriptionComments) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly synced?: { readonly on: () => boolean } | undefined;
}

type CommentPart = keyof typeof TASK_COMMENTS_READ.parts;

type CommentLiveRows = typeof TASK_COMMENTS_READ.rows.Type;

interface HeldCommentRows {
  readonly threads: Map<string, CommentLiveRows["threads"][number]>;
  readonly entries: Map<string, CommentLiveRows["entries"][number]>;
  readonly files: Map<string, CommentLiveRows["files"][number]>;
}

function heldCommentRows(rows: CommentLiveRows): HeldCommentRows {
  return {
    threads: new Map(rows.threads.map((row) => [row.id, row])),
    entries: new Map(rows.entries.map((row) => [row.id, row])),
    files: new Map(rows.files.map((row) => [row.attachmentId, row])),
  };
}

function joinedCommentRows(
  held: HeldCommentRows,
  moved: CommentLiveRows,
  goneOf: (part: CommentPart) => readonly string[],
): HeldCommentRows {
  const joined = <Row>(
    rows: Map<string, Row>,
    left: (key: string, row: Row) => boolean,
    answered: [string, Row][],
  ) => {
    const next = new Map([...rows].filter(([key, row]) => !left(key, row)));

    for (const [key, row] of answered) next.set(key, row);

    return next;
  };

  const goneThreads = new Set(goneOf("threads"));
  const goneEntries = new Set(goneOf("entries"));
  const movedEntries = new Set([...goneEntries, ...moved.entries.map((row) => row.id)]);

  return {
    threads: joined(
      held.threads,
      (key) => goneThreads.has(key),
      moved.threads.map((row) => [row.id, row]),
    ),
    entries: joined(
      held.entries,
      (key) => goneEntries.has(key),
      moved.entries.map((row) => [row.id, row]),
    ),
    files: joined(
      held.files,
      (_key, row) => movedEntries.has(row.entryId),
      moved.files.map((row) => [row.attachmentId, row]),
    ),
  };
}

function rowsOfHeld(held: HeldCommentRows): CommentLiveRows {
  return {
    threads: [...held.threads.values()],
    entries: [...held.entries.values()],
    files: [...held.files.values()],
  };
}

const KEPT_THREADS = { DESCRIPTION: 40, PAGE: 20, MEDIA: 20 } as const;

const keptThreadsSchema = Schema.Array(descriptionCommentThreadSchema);

function keptThreadsOf(
  store: HeldKeptStore,
  read: string,
  entries: number,
  idOf: (subject: CommentSubjectKey) => string,
): HeldKept<CommentSubjectKey, readonly DescriptionCommentThread[]> {
  return keptHeld(store, {
    read,
    version: 1,
    entries,
    keyOf: idOf,
    schema: keptThreadsSchema,
    keptOf: (threads: readonly DescriptionCommentThread[]) => threads,
    rowsOf: (threads): readonly DescriptionCommentThread[] => threads,
  });
}

function keptThreads(
  store: HeldKeptStore,
  confirmed: (subject: CommentSubjectKey) => readonly DescriptionCommentThread[] | undefined,
): HeldKept<CommentSubjectKey, readonly DescriptionCommentThread[]> {
  const description = keptThreadsOf(
    store,
    "descriptionComments",
    KEPT_THREADS.DESCRIPTION,
    (subject) => subject.taskId ?? "",
  );

  const page = keptThreadsOf(
    store,
    "pageComments",
    KEPT_THREADS.PAGE,
    (subject) => subject.pageId ?? subject.taskId ?? "",
  );

  const media = keptThreadsOf(
    store,
    "mediaComments",
    KEPT_THREADS.MEDIA,
    (subject) => subject.mediaId ?? subject.taskId ?? "",
  );

  const kindOf = (subject: CommentSubjectKey) =>
    subject.pageId !== undefined ? page : subject.mediaId !== undefined ? media : description;

  return {
    loaded: (subject) => kindOf(subject).loaded(subject),
    keep: (subject) => {
      const threads = confirmed(subject);

      return threads === undefined ? Effect.void : kindOf(subject).keep(subject, threads);
    },
    forget: (subject) => kindOf(subject).forget(subject),
  };
}

function taskThreadsOnDisk(
  collection: RowCollection<CommentThreadRow, string>,
  subject: CommentSubjectKey,
): Effect.Effect<readonly CommentThreadRow[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ thread: collection })
            .where(({ thread }) => eq(thread.taskId, subject.taskId ?? WARMED_TASK)),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (found) =>
      found.map((each) => rowOf<CommentThreadRow, object>(each)).filter(isCommentThreadRow),
  );
}

function allThreadsOnDisk(
  collection: RowCollection<CommentThreadRow, string>,
): Effect.Effect<readonly CommentThreadRow[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) => q.from({ thread: collection }),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (found) =>
      found.map((each) => rowOf<CommentThreadRow, object>(each)).filter(isCommentThreadRow),
  );
}

function threadsOnDisk(
  collection: RowCollection<CommentThreadRow, string>,
  subject: CommentSubjectKey,
): Effect.Effect<readonly CommentThreadRow[]> {
  const found =
    subject.taskId === undefined
      ? allThreadsOnDisk(collection)
      : taskThreadsOnDisk(collection, subject);

  return Effect.map(found, (rows) => rows.filter((row) => ownsCommentThread(subject, row)));
}

function threadsOwned(
  collection: RowCollection<CommentThreadRow, string>,
  subject: CommentSubjectKey,
): Effect.Effect<readonly CommentThreadRow[]> {
  return subject.pageId === undefined &&
    subject.mediaId === undefined &&
    subject.taskId !== undefined
    ? taskThreadsOnDisk(collection, subject)
    : threadsOnDisk(collection, subject);
}

function pooledThreads(
  pool: EntityPool,
  legacy: HeldKeeping<CommentSubjectKey, readonly DescriptionCommentThread[]>,
  confirmed: (subject: CommentSubjectKey) => readonly DescriptionCommentThread[] | undefined,
) {
  return Effect.map(
    pooledSets(
      pool,
      {
        kind: COMMENT_THREAD,
        unread: "host.commentThreads.pooledUnread",
        onDisk: threadsOnDisk,
        owned: threadsOwned,
        stored: homedRow,
        line: drawnThread,
        order: OLDEST_FIRST,
        latest: confirmed,
      },
      legacy,
    ),
    (pooled): HeldKept<CommentSubjectKey, readonly DescriptionCommentThread[]> => ({
      loaded: pooled.loaded,
      keep: (subject) => {
        const threads = confirmed(subject);

        return threads === undefined ? Effect.void : pooled.keep(subject, threads);
      },
      forget: pooled.forget,
    }),
  );
}

export const descriptionCommentReads = Effect.fnUntraced(function* (
  dependencies: DescriptionCommentReadsDependencies,
) {
  const confirmed = MutableHashMap.empty<CommentSubjectKey, readonly DescriptionCommentThread[]>();

  const confirmedOf = (subject: CommentSubjectKey) =>
    Option.getOrUndefined(MutableHashMap.get(confirmed, subject));

  const follow = (
    subject: CommentSubjectKey,
    answers: HeldAnswers<readonly DescriptionCommentThread[]>,
  ) =>
    Effect.scoped(
      Effect.gen(function* () {
        let answered = false;
        let open = true;
        let wait: TxWait | undefined;
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            open = false;
          }),
        );

        const threads: HeldRows<CommentThreadRow> = yield* dependencies.pool.stand(COMMENT_THREAD, {
          kept: ephemeral(NOT_KEPT.HOLDER),
          redraw: () => Effect.sync(() => drawn()),
          confirmation: () => (wait === undefined ? undefined : (txid) => confirmWrite(wait, txid)),
          adopts: (row) => ownsCommentThread(subject, row),
        });

        const drawn = () => {
          if (!answered || !open) return;
          MutableHashMap.set(confirmed, subject, threads.synced().map(drawnThread));
          answers.answered(threads.rows().map(drawnThread));
        };

        const userId = dependencies.accountId();

        const seal = (poll: boolean, after?: string, sync?: string) =>
          dependencies.gate() && userId !== undefined
            ? dependencies.seal(followOf(subject), userId, poll, after, sync)
            : Effect.succeed<LiveFailure>({ ...LIVE_SIGNED_OUT, gone: true });

        const attempt = Effect.gen(function* () {
          let held: HeldCommentRows | undefined;
          let synced = false;
          const first = yield* firstRead(seal(false, undefined, ""));

          if ("failure" in first) {
            if (first.failure === TASK_CALL_FAILURE.NOT_FOUND) {
              answers.refused(refusedFacts(first.failure, first.cause));
            } else answers.unanswered(first.cause);

            return first.gone !== true;
          }

          const standingRows = (
            rows: CommentLiveRows,
            standing: SyncStanding | undefined,
            read: SealedRead<CommentPart>,
          ): CommentLiveRows => {
            const past = standing?.past !== undefined;
            synced = standing !== undefined;
            held =
              past && held !== undefined
                ? joinedCommentRows(held, rows, (part) => read.queries[part].gone ?? [])
                : heldCommentRows(rows);

            return rowsOfHeld(held);
          };

          yield* followTakingRows(
            {
              poll: (after, _cursor, sync) => seal(true, synced ? undefined : after, sync),
              onTxWait: (handed) => {
                wait = handed;
              },
            },
            first,
            TASK_COMMENTS_READ.rows,
            (rows, standing, read) =>
              Effect.andThen(
                threads.answer(
                  threadsOfLiveRows(standingRows(rows, standing, read)).map((thread) =>
                    homedRow(subject, thread),
                  ),
                ),
                Effect.sync(() => {
                  answered = true;
                  drawn();
                }),
              ),
          ).pipe(Effect.ignore);

          return true;
        });

        yield* restarting(attempt);
      }),
    );

  const legacy: HeldKeeping<CommentSubjectKey, readonly DescriptionCommentThread[]> =
    dependencies.held === undefined ? NOT_STORED : keptThreads(dependencies.held, confirmedOf);

  const kept =
    dependencies.synced === undefined
      ? legacy
      : switchedKept(
          dependencies.synced.on,
          yield* pooledThreads(dependencies.pool, legacy, confirmedOf),
          legacy,
        );

  return yield* heldSlice<typeof LIVE_READ.DESCRIPTION_COMMENTS, CommentSubjectKey>({
    empty: NO_DESCRIPTION_COMMENTS,
    path: (subject) =>
      subject.pageId !== undefined
        ? [COMMENT_SUBJECT.PAGE, subject.pageId]
        : subject.mediaId !== undefined
          ? [COMMENT_SUBJECT.MEDIA, subject.mediaId]
          : [COMMENT_SUBJECT.DESCRIPTION, subject.taskId ?? ""],
    gate: dependencies.gate,
    follow,
    tell: dependencies.tell,
    kept,
  });
});
