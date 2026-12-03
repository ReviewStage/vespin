import { TASK_COMMENTS_READ, threadsOfLiveRows } from "@repo/features/description-comment-live";
import {
  type DescriptionCommentThread,
  descriptionCommentThreadSchema,
} from "@repo/features/description-comment-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  COMMENT_SUBJECT,
  TASK_CALL_FAILURE,
  type TasksCommentsFollow,
} from "@repo/features/tasks-view";
import { type EntityPool, ephemeral, fieldKind, type HeldRows, NOT_KEPT } from "@repo/sync";
import { Data, Effect, MutableHashMap, Option, Schema } from "effect";
import { type AppDescriptionComments, NO_DESCRIPTION_COMMENTS } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED, turningOf } from "./held-kept.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
  type TxWait,
} from "./live-follow.js";

export type CommentThreadRow = DescriptionCommentThread & { readonly taskId: string };

export const COMMENT_THREAD = fieldKind((row: CommentThreadRow) => row.id);

export class CommentSubjectKey extends Data.Class<{
  readonly taskId: string;
  readonly pageId: string | undefined;
}> {}

export function commentSubjectOf(follow: TasksCommentsFollow): CommentSubjectKey {
  return new CommentSubjectKey({ taskId: follow.taskId, pageId: follow.pageId });
}

function followOf(subject: CommentSubjectKey): TasksCommentsFollow {
  return subject.pageId === undefined
    ? { taskId: subject.taskId }
    : { taskId: subject.taskId, pageId: subject.pageId };
}

function drawnThread({ taskId: _taskId, ...thread }: CommentThreadRow): DescriptionCommentThread {
  return thread;
}

export interface DescriptionCommentReadsDependencies {
  readonly pool: EntityPool;
  /** The subject's comments with their rows inline, held past `after`, or, where `sync` is named, read by sync id past it, whole where it is empty. */
  readonly seal: (
    subject: TasksCommentsFollow,
    userId: string,
    poll: boolean,
    after?: string,
    sync?: string,
  ) => Effect.Effect<SealedRead<CommentPart> | LiveFailure>;
  /** Whether a follow of the task's comments started now reads by sync id, each answer past the last only what moved (Instant surfaces in its workspace); read whole each time it moves otherwise. */
  readonly bySync?: (taskId: string) => boolean;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppDescriptionComments) => void;
  readonly held?: HeldKeptStore | undefined;
}

/** The comments read's parts. */
type CommentPart = keyof typeof TASK_COMMENTS_READ.parts;

type CommentLiveRows = typeof TASK_COMMENTS_READ.rows.Type;

/** Each part's rows a follow by sync id holds, by the key its part declares. */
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

/**
 * The rows held with what moved past them laid over: each part's gone rows
 * left out, then its rows answered taken over those of their key. Note that
 * the files of an entry that moved or is gone are left out before the
 * answer's are taken, since the service answers every file of an entry
 * that moved and names no file gone.
 */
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

const KEPT_THREADS = { DESCRIPTION: 40, PAGE: 20 } as const;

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
    (subject) => subject.taskId,
  );

  const page = keptThreadsOf(
    store,
    "pageComments",
    KEPT_THREADS.PAGE,
    (subject) => subject.pageId ?? subject.taskId,
  );

  const kindOf = (subject: CommentSubjectKey) =>
    subject.pageId === undefined ? description : page;

  return {
    loaded: (subject) => kindOf(subject).loaded(subject),
    keep: (subject) => {
      const threads = confirmed(subject);

      return threads === undefined ? Effect.void : kindOf(subject).keep(subject, threads);
    },
    forget: (subject) => kindOf(subject).forget(subject),
    ...turningOf(description),
  };
}

export function descriptionCommentReads(dependencies: DescriptionCommentReadsDependencies) {
  const confirmed = MutableHashMap.empty<CommentSubjectKey, readonly DescriptionCommentThread[]>();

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
          adopts: (row) => row.taskId === subject.taskId && row.page?.id === subject.pageId,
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
            : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true });

        const attempt = Effect.gen(function* () {
          // Note that a follow by sync id starts whole each time, so it keeps no sync id past the rows it holds, and its rows are held only while it stands.
          const bySync = dependencies.bySync?.(subject.taskId) === true;
          let held: HeldCommentRows | undefined;
          /** Whether the last answer stood by sync id; one that did not, as a service from before the read answered by sync id does, is polled past its digest. */
          let synced = false;
          const first = yield* seal(false, undefined, bySync ? "" : undefined);

          if ("failure" in first) {
            if (first.failure === TASK_CALL_FAILURE.NOT_FOUND) answers.refused();
            else answers.unanswered();

            return first.gone !== true;
          }

          /** The rows an answer leaves standing: those it carries where it is whole, or, past the reader's sync id, those it carries laid over the rows held. */
          const standingRows = (
            rows: CommentLiveRows,
            standing: SyncStanding | undefined,
            read: SealedRead<CommentPart>,
          ): CommentLiveRows => {
            if (!bySync) return rows;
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
              // Note that a poll past an answer that stood by sync id names no digest, since a delta's digests are of what moved alone, and one past any other names it, so a service that answers no sync id holds it as before.
              poll: (after, _cursor, sync) =>
                seal(true, synced ? undefined : after, bySync ? sync : undefined),
              onTxWait: (handed) => {
                wait = handed;
              },
            },
            first,
            TASK_COMMENTS_READ.rows,
            (rows, standing, read) =>
              Effect.andThen(
                threads.answer(
                  threadsOfLiveRows(standingRows(rows, standing, read)).map((thread) => ({
                    ...thread,
                    taskId: subject.taskId,
                  })),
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

  return heldSlice<typeof LIVE_READ.DESCRIPTION_COMMENTS, CommentSubjectKey>({
    empty: NO_DESCRIPTION_COMMENTS,
    path: (subject) =>
      subject.pageId === undefined
        ? [COMMENT_SUBJECT.DESCRIPTION, subject.taskId]
        : [COMMENT_SUBJECT.PAGE, subject.pageId],
    gate: dependencies.gate,
    follow,
    tell: dependencies.tell,
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : keptThreads(dependencies.held, (subject) =>
            Option.getOrUndefined(MutableHashMap.get(confirmed, subject)),
          ),
  });
}
