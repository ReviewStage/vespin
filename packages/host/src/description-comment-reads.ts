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
import { type EntityPool, fieldKind, type HeldRows } from "@repo/sync";
import { Data, Effect, MutableHashMap, Option, Schema } from "effect";
import { type AppDescriptionComments, NO_DESCRIPTION_COMMENTS } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SealedRead,
  type TxWait,
} from "./live-follow.js";

/**
 * description-comment-reads.ts -- a task's comments, its description's own threads or one page's, each thread one row of the sync engine's pool, followed for main over the service's held poll while a window shows them, and told whole on the app state as they change, every write standing drawn over them.
 *
 * A thread is a kind of the pool (`@repo/sync`), its comments and the lines
 * of what happened to it carried on its row, since the read answers a
 * thread whole and every change of one, a comment's among them, moves the
 * thread's revision. The host follows a subject's live read (`live-push.ts`)
 * the first time a window holds it, and keeps the few let go latest
 * followed (`heldSlice`), so a window stepping back to a description or a page
 * draws its threads from where they stand; every held subject is told on
 * the one slice the windows draw (`LIVE_READ.DESCRIPTION_COMMENTS`), a description's by
 * its task and a page's by the page, never its version. A page's subject
 * names its task too, which the service reads it by.
 *
 * Each subject's read stands on the threads it answered, and on a thread a
 * write made under it while that write stands, so a thread started draws in
 * its subject before the service answers. A write to a thread
 * (`description-comment-writes.ts`) is drawn over it in whichever subject holds it
 * the moment it is asked, and stands until that subject's read carries its
 * transaction, through the wait its follow hands, or is taken back where
 * the service refused it. Nothing is drawn of a subject until its read
 * first answers, but the threads kept from an earlier launch: each subject
 * a window opened keeps its threads on disk (`held-kept.ts`), drawn as a
 * window holds it until its read first answers in their place.
 */

/** A thread as the pool holds it: the wire's thread and the task it is on, by which a subject's read knows a thread made under it. */
export type CommentThreadRow = DescriptionCommentThread & { readonly taskId: string };

/** A thread of a task's comments as the pool holds it, by its id, every write to it a change of its fields, its deletion, or a thread made. */
export const COMMENT_THREAD = fieldKind((row: CommentThreadRow) => row.id);

/** One subject of a task's comments, as the host keys its follow: the description's own threads where it names no page. */
export class CommentSubjectKey extends Data.Class<{
  readonly taskId: string;
  readonly pageId: string | undefined;
}> {}

/** The subject a window names comments by, as their key. */
export function commentSubjectOf(follow: TasksCommentsFollow): CommentSubjectKey {
  return new CommentSubjectKey({ taskId: follow.taskId, pageId: follow.pageId });
}

/** The subject the service reads a key by. */
function followOf(subject: CommentSubjectKey): TasksCommentsFollow {
  return subject.pageId === undefined
    ? { taskId: subject.taskId }
    : { taskId: subject.taskId, pageId: subject.pageId };
}

/** A thread as the windows draw it, without the task the pool keys its subject by. */
function drawnThread({ taskId: _taskId, ...thread }: CommentThreadRow): DescriptionCommentThread {
  return thread;
}

/** A read the service did not answer, `gone` where it names nothing the account reaches. */

export interface DescriptionCommentReadsDependencies {
  /** The pool every subject's threads stand in. */
  readonly pool: EntityPool;
  /** The subject's read for the account named, its rows inline, held past `after` where it names one; or why the service answered none. */
  readonly seal: (
    subject: TasksCommentsFollow,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<SealedRead<"threads" | "entries" | "files"> | LiveFailure>;
  /** The account signed in now, which a follow is read for from its first read on; none where nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  readonly tell: (held: AppDescriptionComments) => void;
  /** Where the account keeps each subject's threads a window opened across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
}

/** How many tasks' description threads, and how many pages' threads, keep their last read across a launch, the oldest opened let go first. */
const KEPT_THREADS = { DESCRIPTION: 40, PAGE: 20 } as const;

/** The threads of one subject as they are kept across a launch. */
const keptThreadsSchema = Schema.Array(descriptionCommentThreadSchema);

/** The threads of one kind of subject, kept in `store` under `read`, by the id `idOf` names it by. */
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

/**
 * Each subject's threads a window opened, kept in `store` across a launch:
 * a description's under its task, and a page's under the page, each read
 * apart, so neither's keys are built of the other's. Note that what is kept
 * is the threads as the service last answered them (`confirmed`), never the
 * threads drawn with a write standing over them, so a reply the service
 * then refuses is never drawn as posted on the next launch.
 */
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
  };
}

/**
 * The held lifetime over every subject's follow (`heldSlice`), told whole on
 * the held comments' slice: each subject's threads as its read last
 * answered them, every write standing drawn over them, kept where a later
 * read does not answer, and failed where it never answered. Each answer's
 * threads are taken before its transactions are carried on to a write
 * waiting for them (`followTakingRows`), so a thread a write started stands
 * drawn until the read draws it. A follow that stops is followed again
 * (`restarting`), and a subject the service refuses for good is followed no
 * longer, until every window lets it go and one holds it anew. Note that its type is the slice's as
 * `heldSlice` answers it, never spelled here, so it follows that type as it
 * moves.
 */
export function descriptionCommentReads(dependencies: DescriptionCommentReadsDependencies) {
  /** Each subject's threads as the service last answered them, no write drawn over them, which is what is kept of it across a launch. */
  const confirmed = MutableHashMap.empty<CommentSubjectKey, readonly DescriptionCommentThread[]>();

  const follow = (
    subject: CommentSubjectKey,
    answers: HeldAnswers<readonly DescriptionCommentThread[]>,
  ) =>
    Effect.scoped(
      Effect.gen(function* () {
        // Note that nothing is drawn before the read first answers, nor once its follow was let go, since a follow let go draws for no window.
        let answered = false;
        let open = true;
        let wait: TxWait | undefined;
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            open = false;
          }),
        );

        const threads: HeldRows<CommentThreadRow> = yield* dependencies.pool.stand(COMMENT_THREAD, {
          redraw: () => Effect.sync(() => drawn()),
          confirmation: () => (wait === undefined ? undefined : (txid) => confirmWrite(wait, txid)),
          // Note that a thread started shows in the subject it was started in alone: its task's description, or the page it names.
          adopts: (row) => row.taskId === subject.taskId && row.page?.id === subject.pageId,
        });

        const drawn = () => {
          if (!answered || !open) return;
          MutableHashMap.set(confirmed, subject, threads.synced().map(drawnThread));
          answers.answered(threads.rows().map(drawnThread));
        };

        // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
        const userId = dependencies.accountId();

        const seal = (poll: boolean, after?: string) =>
          dependencies.gate() && userId !== undefined
            ? dependencies.seal(followOf(subject), userId, poll, after)
            : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true });

        // Note that each answer's threads are taken before its transactions are carried on, so a thread started here stands drawn by its write until the read draws it.
        const attempt = Effect.gen(function* () {
          const first = yield* seal(false);

          // Note that a subject the account no longer reaches lets go of what the device kept of its threads, so they are never drawn again.
          if ("failure" in first) {
            if (first.failure === TASK_CALL_FAILURE.NOT_FOUND) answers.refused();
            else answers.unanswered();

            return first.gone !== true;
          }

          yield* followTakingRows(
            {
              poll: (after) => seal(true, after),
              onTxWait: (handed) => {
                wait = handed;
              },
            },
            first,
            TASK_COMMENTS_READ.rows,
            (rows) =>
              Effect.andThen(
                threads.answer(
                  threadsOfLiveRows(rows).map((thread) => ({ ...thread, taskId: subject.taskId })),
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
        ? undefined
        : keptThreads(dependencies.held, (subject) =>
            Option.getOrUndefined(MutableHashMap.get(confirmed, subject)),
          ),
  });
}
