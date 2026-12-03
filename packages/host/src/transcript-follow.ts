import { CALL_FAULT } from "@repo/features";
import {
  AGENT_TRANSCRIPT_READ,
  type AgentTranscriptLiveAnswer,
  type AgentTranscriptLiveRows,
} from "@repo/features/agent-transcript-live";
import {
  AGENT_CALL_FAILURE,
  type AgentMessagesAnswerView,
  type AgentTranscriptPage,
} from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentOlderAnswer,
  type AgentTranscriptMessage,
  agentBeforeSchema,
  agentCursorSchema,
  agentMessagesAnswerSchema,
  agentOlderAnswerSchema,
  applyMessagesPage,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT, type TranscriptNowAnswer } from "@repo/features/live-wire";
import { joinedWindowRows, windowMessagesOf } from "@repo/features/transcript-window";
import { MESSAGE_ROLE, type WireBoundaryInput } from "@repo/wire";
import {
  Clock,
  Data,
  Duration,
  Effect,
  Fiber,
  Option,
  Predicate,
  RcMap,
  Result,
  Schedule,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect";
import type {
  AppTranscript,
  AppTranscriptGap,
  AppTranscriptNewestRead,
  AppTranscriptRead,
} from "./app-state.js";
import { PlatformLoopStalls } from "./effect/seams.js";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import {
  keptRun,
  type LogPage,
  type LogWindow,
  withGapPage,
  withNewestPage,
  withOlderPage,
  withRowsPage,
} from "./kept-log.js";
import type { HeldAnswers } from "./live-collection.js";
import {
  decodedLiveRows,
  followBackoffWhile,
  LIVE_STATE,
  type LiveState,
  resealWait,
  type SealedRead,
  waitOrRegained,
} from "./live-follow.js";

/**
 * transcript-follow.ts -- a coding agent's transcript, or one of its workers', followed here over the service's held poll for the windows that draw it, each page laid on its app-state slice as it is read.
 *
 * A follow opens on what the slice still holds of the transcript, where a
 * window held it lately or a launch before kept it with its cursor, which
 * the window draws before the service is asked anything, and reads on from
 * its cursor; otherwise with the transcript's newest page, read beside the
 * live read rather than after it, so the window draws the end of the
 * transcript after one request. Every page is laid over what is held,
 * never in its place (`kept-log.ts`). The older pages are the window's to
 * ask for, each laid before the messages held, or inside a gap it reads
 * into (`olderPageLaid`). The page past the window's cursor is read at once,
 * beside the live read rather than after it, so a window held or newly read
 * is caught up a round trip sooner. Once the statements the pages are read
 * from (`live/reads/agent-transcript.ts` on the service) are followed, the
 * follow reads past the cursor again, which misses nothing written
 * meanwhile, then the next page at once while the last came back full. A
 * page with fewer than a page's most is caught up.
 * From then on the newest messages are the statements' own rows (`window`,
 * `windowParts`), which the follow draws (`windowMessagesOf`) and tells as
 * they change, with no page read again. The live read answers those rows
 * only past the cursor it last named, so the follow joins each answer onto
 * the rows it holds by message id (`joinedWindowRows`), and takes an answer whole
 * where it names no cursor of the follow's, as after a rewind; a page is
 * read again only when the
 * turns, the titles, the workers, the queue, a device agent's launch, or
 * the calls standing on the agent move, since what it carries beside its messages, the agent's status, its
 * usage priced from the model catalog, its context, its workers, and where
 * its launch stands, is still the service's.
 * Where the service says the clock alone may move the page in so long, as
 * an agent passing the grace its first turn had to land in or the window of
 * a title it waits on closing, which no row says, the page is read again
 * then too.
 *
 * The live read is let go a while after the last follow let go of it. A
 * first read the service did not answer is asked for again on
 * `FOLLOW_BACKOFF`, as every live follow is, its wait doubling and ended at
 * once where the service answers again: for as long as its calls get no
 * answer at all, so a transcript opened offline reads itself the moment the
 * connection is back, and otherwise up to `RESEALS` refusals, and then the
 * follow is told the transcript could not be read, which the window offers
 * to try again, as it is where the live read stops for good. One the
 * account does not reach is told not found. Each page read is laid with how
 * it was read (`AppTranscriptRead`): when it was asked and answered, when it
 * was laid, and the longest the process stood still meanwhile, which the
 * window's spans say where the wait went.
 */

/** How many transcripts no window holds any longer stay drawn at most, the least recently let go closed first. */
export const HELD_TRANSCRIPTS = 8;

/** How many bytes of JSON every transcript no window holds comes to at most. */
export const HELD_BYTES = 4 * 1024 * 1024;

/** How many bytes one transcript no window holds may come to; one past it is closed rather than cut, since one cut from its oldest end would no longer meet its `before`. */
export const HELD_BYTES_EACH = HELD_BYTES / 4;

/** How long a live read no follow holds is kept, so the window's next read finds it standing. */
const IDLE = Duration.seconds(30);

/** How many refusals of a read the service answered are asked for again before the follow says the transcript could not be read: on `FOLLOW_BACKOFF`, about half a minute. */
const RESEALS = 4;

/** Whether a failure's own facts say its call got no answer: it ended on the network or its deadline, anywhere down its chain (`CALL_FAULT.NETWORK`). */
function noAnswer(facts: FailureFacts | undefined): boolean {
  if (facts === undefined) return false;

  return facts.fault === CALL_FAULT.NETWORK || noAnswer(facts.cause);
}

/**
 * Whether a read that failed is asked again, counting from the first
 * failure: always where its call got no answer (`noAnswer`), since the read
 * is then waiting for the connection rather than refused, and up to
 * `RESEALS` refusals the service answered.
 */
function resealing(): (failed: Failed) => boolean {
  let refused = 0;

  return (failed) => {
    if (noAnswer(failed.cause)) return true;
    refused += 1;

    return refused <= RESEALS;
  };
}

/** The service did not answer the transcript's live read, asked again as `resealing` allows: the last failure it answered, and what failed beneath it where the client said. */
class SealUnanswered extends Data.TaggedError("SealUnanswered")<{
  readonly failure: string;
  readonly cause?: FailureFacts;
}> {}

/** Which transcript: an agent's own, or one of its workers' by the delegation call that started it. A task's planning workers are keyed by their composer's own key, on the same terms. */
export class TranscriptKey extends Data.Class<{
  readonly agentId: string;
  readonly callId: string | undefined;
}> {}

/** The newest messages as the rows last drew them, and the lowest and highest sequence among them. */
interface Drawn {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly lowest: number;
  readonly highest: number;
  /** The conversation's journal revision as delivered beside them, which every change to a message past it counts up; none before the conversation's row lands. */
  readonly revision: number | undefined;
  /** The developer's lines among them that no turn has taken yet, by id, each of which puts the agent to work. */
  readonly awaiting: ReadonlySet<string>;
  /** The agent's queue revision as delivered beside them; none before its first change, and from a service older than the queue. */
  readonly queueRevision: number | undefined;
}

/** What the statements last delivered: what a page beside the messages is read by, as one digest any change to it moves, and the newest messages drawn. */
type TranscriptState = LiveState<
  { readonly digest: string; readonly drawn: Drawn },
  { readonly cause: FailureFacts }
>;

/** What a transcript's read is answered from. */
type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly state: SubscriptionRef.SubscriptionRef<TranscriptState>;
    }
  | { readonly kind: typeof LIVE_STATE.REFUSED };

/** A failure as the service answered one, with what failed beneath it where the client said. */
interface Failed {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface TranscriptFollowDependencies<Key = TranscriptKey> {
  /** The transcript's live read, its rows inline, held past `after` where it names one, its newest messages past `cursor`; not found, or a failure where the service answered none. */
  readonly seal: (
    key: Key,
    poll: boolean,
    userId: string,
    after?: string,
    cursor?: string,
  ) => Effect.Effect<AgentTranscriptLiveAnswer | Failed>;
  /** The account signed in now, which a follow is read for from its first read on; none where nobody is. */
  readonly accountId: () => string | undefined;
}

/** The live reads the windows' follows share, each held while followed and a while after. */
export type TranscriptFollows<Key = TranscriptKey> = RcMap.RcMap<Key, Standing, SealUnanswered>;

/**
 * The rows a page beside the messages is read by as one text, in no order of
 * Postgres's, so only a change to one moves it: the turns, the titles, the
 * workers, the queue's revision, a device agent's newest launch line, a
 * first launch's boot, the voice calls standing on the agent, and the developer's lines still awaiting a turn. Note that the messages and the journal's revision are left out,
 * because the window's own rows carry the messages; and that a line awaiting
 * its turn is in, because whoever wrote it, a queue's hand-off or another
 * member, the agent's status moves with it, which only a page says. Held
 * here alone, so it needs no hash, and the host loads where no `node:`
 * module does.
 */
function digestOf(rows: AgentTranscriptLiveRows): string {
  const parts = {
    turns: rows.turns,
    conversation: rows.conversation.map(({ id, title }) => ({ id, title })),
    agent: rows.agent,
    workers: rows.workers,
    queue: rows.queueRevision ?? [],
    launch: rows.launch ?? [],
    boot: rows.boot ?? [],
    calls: rows.calls ?? [],
    awaiting: rows.window
      .filter((row) => row.role === MESSAGE_ROLE.USER && row.turnStatus === null)
      .map(({ id }) => ({ id })),
  };

  return JSON.stringify(
    Object.entries(parts).map(
      ([part, list]) => [part, list.map((row) => JSON.stringify(row)).toSorted()] as const,
    ),
  );
}

/** A value as JSON with every object's keys in order, so two messages alike read alike whichever read built them. */
function canonical<Value>(value: Value): string {
  return JSON.stringify(value, (_key, held: WireBoundaryInput) =>
    Predicate.isObject(held)
      ? Object.fromEntries(
          Object.entries(held).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : held,
  );
}

/** The window's messages as the rows draw them, with the sequences they span. */
function drawnOf(rows: AgentTranscriptLiveRows): Drawn {
  const seqs = rows.window.map((row) => row.seq);
  const revisions = rows.conversation.map((row) => row.revision);
  const queue = (rows.queueRevision ?? []).map((row) => row.revision);

  return {
    messages: windowMessagesOf(rows.window, rows.windowParts),
    lowest: seqs.length === 0 ? 0 : Math.min(...seqs),
    highest: seqs.length === 0 ? 0 : Math.max(...seqs),
    revision: revisions.length === 0 ? undefined : Math.max(...revisions),
    awaiting: new Set(
      rows.window
        .filter((row) => row.role === MESSAGE_ROLE.USER && row.turnStatus === null)
        .map((row) => row.id),
    ),
    queueRevision: queue.length === 0 ? undefined : Math.max(...queue),
  };
}

type CursorPartsResult = { readonly seq: number; readonly revision: string };

/** A cursor's highest message sequence, and the journal revision it was read at. */
function cursorParts(cursor: string): CursorPartsResult {
  const [seq = "0", revision = "0"] = cursor.split(":");

  return { seq: Number(seq), revision };
}

/**
 * The read as the host follows it: every statement the service answered but
 * the count of its messages, which released desktops wake on and this host
 * needs no longer, since the window's own rows carry the messages.
 */
function followedRead(sealed: AgentTranscriptLiveAnswer): SealedRead<string> {
  const { messages: _messages, ...queries } = sealed.queries;

  // Note that a part an older service does not answer, the queue's, is absent from its answer, so it is not followed.
  return { url: sealed.url, queries };
}

/** A read's answer as the host follows it: the read without the count of its messages, or the failure as answered. */
function followedAnswer<Failure extends Failed>(answer: AgentTranscriptLiveAnswer | Failure) {
  return "failure" in answer ? answer : followedRead(answer);
}

/**
 * A poll's answer as the follow takes it: a refusal of its session as signed
 * out, while the account the follow was read for still stands, is a poll the
 * service did not answer, asked again on the live read's backoff. Note that
 * the access token lapses every hour and a poll's 401 renews it once, so a
 * renewal that did not land (a dropped connection, a slow auth service) would
 * otherwise end the read for good with the account still signed in; a sign-out
 * or another account clears `stands`, and the refusal then ends it as before.
 */
function polledAnswer(answer: AgentTranscriptLiveAnswer | Failed, stands: boolean) {
  if (!stands || !("failure" in answer) || answer.failure !== LIVE_SIGNED_OUT.failure) {
    return followedAnswer(answer);
  }

  return { failure: AGENT_CALL_FAILURE.UNANSWERED };
}

/** The transcript's first read, its newest messages past the start, asked again on `FOLLOW_BACKOFF` as `resealing` allows while the service does not answer; none where the account does not reach it. */
function sealedOf(
  seal: (
    poll: boolean,
    after?: string,
    cursor?: string,
  ) => Effect.Effect<AgentTranscriptLiveAnswer | Failed>,
): Effect.Effect<Option.Option<AgentTranscriptLiveAnswer>, SealUnanswered> {
  const again = resealing();

  return seal(false, undefined, AGENT_CURSOR_START).pipe(
    Effect.flatMap((answer) => {
      if (!("failure" in answer)) return Effect.succeed(Option.some(answer));

      if (
        answer.failure === AGENT_CALL_FAILURE.NOT_FOUND ||
        answer.failure === LIVE_SIGNED_OUT.failure
      ) {
        return Effect.succeed(Option.none());
      }

      const { failure, cause } = answer;

      return Effect.fail(
        new SealUnanswered(cause === undefined ? { failure } : { failure, cause }),
      );
    }),
    Effect.retry(followBackoffWhile((unsealed: SealUnanswered) => again(unsealed))),
  );
}

/** The map a composer holds for as long as it stands. */
export function transcriptFollows<Key = TranscriptKey>(
  dependencies: TranscriptFollowDependencies<Key>,
): Effect.Effect<TranscriptFollows<Key>, never, Scope.Scope> {
  return RcMap.make({
    idleTimeToLive: IDLE,
    lookup: (key: Key) =>
      Effect.gen(function* () {
        // The account the follow starts for, which every poll names, so one under another's session is refused as signed out.
        const userId = dependencies.accountId();

        const seal = (
          poll: boolean,
          after?: string,
          cursor?: string,
        ): Effect.Effect<AgentTranscriptLiveAnswer | Failed> =>
          userId === undefined
            ? Effect.succeed(LIVE_SIGNED_OUT)
            : dependencies.seal(key, poll, userId, after, cursor);

        const first = yield* sealedOf(seal);

        if (Option.isNone(first)) return { kind: LIVE_STATE.REFUSED } as const;
        const state = yield* SubscriptionRef.make<TranscriptState>({ kind: LIVE_STATE.WAITING });
        // A live read that stops for good, its account signed out or another's, or a row that does not decode, marks the state broken.
        yield* Effect.forkScoped(
          Stream.runForEach(
            decodedLiveRows(
              {
                poll: (after, cursor) =>
                  Effect.map(seal(true, after, cursor), (answer) =>
                    polledAnswer(answer, dependencies.accountId() === userId),
                  ),
              },
              followedRead(first.value),
              AGENT_TRANSCRIPT_READ.rows,
              joinedWindowRows,
            ),
            (decoded) =>
              SubscriptionRef.set(state, {
                kind: LIVE_STATE.STANDING,
                digest: digestOf(decoded),
                drawn: drawnOf(decoded),
              }),
          ).pipe(
            Effect.catch((broken) =>
              SubscriptionRef.set(state, {
                kind: LIVE_STATE.BROKEN,
                cause: { _tag: FAILURE_FACT.LIVE_BROKEN, reason: broken.reason },
              }),
            ),
          ),
        );

        return { kind: LIVE_STATE.LIVE, state } as const;
      }),
  });
}

/** The page as the window reads it: the service's word on whether it would have held, and when the clock alone moves it, left here. */
export function windowsPage(
  answer: TranscriptNowAnswer | AgentMessagesAnswerView,
): AgentMessagesAnswerView {
  if (!("holds" in answer)) return answer;
  const { holds: _holds, wakeIn: _wakeIn, ...page } = answer;

  return page;
}

/** A page past a cursor as the follow tells it: caught up where it came back short of a page's most. */
function toldPage(answer: TranscriptNowAnswer | AgentMessagesAnswerView): AgentTranscriptPage {
  const page = windowsPage(answer);

  if ("failure" in page) return page;

  return { ...page, caughtUp: page.messages.length < AGENT_BOUNDS.MESSAGES_PAGE };
}

/** Whether a state is another than the one a page was read at. */
function movedFrom(was: TranscriptState): (state: TranscriptState) => boolean {
  return (state) =>
    state.kind !== was.kind ||
    (state.kind === LIVE_STATE.STANDING &&
      was.kind === LIVE_STATE.STANDING &&
      state.digest !== was.digest);
}

/** A page the service did not answer, which is read again after `resealWait`; not found is the service's last word. */
function unanswered<Answer extends object>(answer: Answer): boolean {
  return "failure" in answer && answer.failure !== AGENT_CALL_FAILURE.NOT_FOUND;
}

/** A page that could not be read, as the window draws it, with what failed beneath it, which the window reports. */
function unansweredPage(cause: FailureFacts): AgentTranscriptPage {
  return { failure: AGENT_CALL_FAILURE.UNANSWERED, cause };
}

/** What a first read the service kept not answering says of itself: the failure it last answered as its code, and what failed beneath that. */
function sealFacts({ failure, cause }: SealUnanswered): FailureFacts {
  return {
    _tag: FAILURE_FACT.SEAL_UNANSWERED,
    code: failure,
    ...(cause === undefined ? undefined : { cause }),
  };
}

/** How one followed transcript is read at once: its newest page, which the follow opens with, and the page past a cursor, with whether the service's held read would have held on it. */
export interface TranscriptReads {
  readonly newest: () => Effect.Effect<
    AgentNewestAnswer | Extract<AgentMessagesAnswerView, { failure: unknown }>
  >;
  readonly after: (after: string) => Effect.Effect<TranscriptNowAnswer | AgentMessagesAnswerView>;
}

/**
 * What the windows hold of one transcript, read and laid by its follow: the
 * rows its slice holds at the transcript's key (`heldSlice`), and how a
 * transcript is laid there, which for an agent's own takes its queue into
 * the sync engine's pool first (`agent-queue-writes.ts`).
 */
export interface HeldTranscript {
  readonly rows: () => AppTranscript | undefined;
  readonly answered: (rows: AppTranscript) => Effect.Effect<void>;
  /** Rows laid from what stands rather than from a page the service answered, which stand as the kept window while that is what they were laid over (`HeldAnswers.redrawn`). */
  readonly redrawn: (rows: AppTranscript) => Effect.Effect<void>;
}

/** A transcript's rows as its slice holds them, laid there as they are told. */
export function heldTranscript(answers: HeldAnswers<AppTranscript>): HeldTranscript {
  return {
    rows: answers.rows,
    answered: (rows) => Effect.sync(() => answers.answered(rows)),
    redrawn: (rows) => Effect.sync(() => answers.redrawn(rows)),
  };
}

/** The log a transcript holds, in `kept-log.ts`'s terms: its messages, where older than them is read, its gaps, and where each page laid on it began. */
type TranscriptLog = LogWindow<AgentTranscriptMessage, string>;

/** `transcript`'s messages, older cursor, gaps, and starts as the log it holds. */
function logOf({ messages, before, gaps, starts }: AppTranscript): TranscriptLog {
  return {
    rows: messages,
    ...(before === undefined ? undefined : { before }),
    ...(gaps === undefined ? undefined : { gaps }),
    ...(starts === undefined ? undefined : { starts }),
  };
}

/** `transcript` with `log` laid in place of the log it held, all else it holds as it stood. */
function withLog(transcript: AppTranscript, log: TranscriptLog): AppTranscript {
  const { before: _before, gaps: _gaps, starts: _starts, ...rest } = transcript;

  return {
    ...rest,
    messages: log.rows,
    ...(log.before === undefined ? undefined : { before: log.before }),
    ...(log.gaps === undefined ? undefined : { gaps: log.gaps }),
    ...(log.starts === undefined ? undefined : { starts: log.starts }),
  };
}

/** An older page as a page of the log, its messages its rows. */
function pageOf({ messages, before }: AgentOlderAnswer): LogPage<AgentTranscriptMessage, string> {
  return before === undefined ? { rows: messages } : { rows: messages, before };
}

/**
 * A transcript as it stands once `page` is told on what was held: a
 * readable page's messages laid over those held (`withNewestPage`,
 * `withRowsPage`), its cursor, and its word on the agent with the queue
 * revision it was read at, counted as a page, and how it was read where a
 * read of the service's laid it; a page that could not be read beside what
 * was held, and one the account no longer reaches in place of all of it.
 */
function toldTranscript(
  stood: AppTranscript | undefined,
  page: AgentTranscriptPage,
  queueRevision: number | undefined,
  read: AppTranscriptRead | undefined,
  drawsGaps: boolean,
): AppTranscript {
  const pages = stood?.pages ?? 0;

  if ("failure" in page) {
    // Note that a transcript the account no longer reaches holds nothing of what it held, as one drawn from before access was checked.
    if (page.failure === AGENT_CALL_FAILURE.NOT_FOUND)
      return { messages: [], pages, failure: page };

    return { ...(stood ?? { messages: [], pages }), failure: page };
  }

  const { messages, cursor, before, newest, ...said } = page;
  const held = stood === undefined ? undefined : logOf(stood);

  // Note that messages held newer than a newest page's newest are ones the rows drew after it was read, unless it was read at another rewind than the one held, or over a window a launch before kept, whose newest it stands in place of.
  const log =
    newest === true
      ? withNewestPage(
          held,
          pageOf({ messages, ...(before === undefined ? undefined : { before }) }),
          {
            apply: applyMessagesPage,
            dropsNewer:
              stood?.word === undefined || stood.pages === 0 || said.rewound !== stood.word.rewound,
            drawsGaps,
          },
        )
      : withRowsPage(held, messages, applyMessagesPage);

  return {
    messages: log.rows,
    ...(log.before === undefined ? undefined : { before: log.before }),
    cursor,
    word: queueRevision === undefined ? said : { ...said, queueRevision },
    pages: pages + 1,
    ...(read === undefined ? undefined : { read }),
    ...(log.gaps === undefined ? undefined : { gaps: log.gaps }),
    ...(log.starts === undefined ? undefined : { starts: log.starts }),
  };
}

/**
 * The drawn messages `fresh` that stand past the window held: none the rows
 * draw before the oldest message the window holds of theirs. Note that those
 * are older than the page the window was told, which its older page reads
 * below it, so joining them on would lay them after its newest, out of
 * order, and a window kept across a launch would keep them in place of the
 * newest page (`keptMessages`); and that the rows draw oldest first
 * (`windowMessagesOf`), so their order is the messages' own.
 */
function pastHeld(
  fresh: readonly AgentTranscriptMessage[],
  drawn: readonly AgentTranscriptMessage[],
  held: readonly AgentTranscriptMessage[],
): readonly AgentTranscriptMessage[] {
  const heldIds = new Set(held.map((message) => message.id));
  const first = drawn.findIndex((message) => heldIds.has(message.id));

  if (first <= 0) return fresh;
  const older = new Set(drawn.slice(0, first).map((message) => message.id));

  return fresh.filter((message) => !older.has(message.id));
}

/** How many agents' own transcripts keep their newest messages across a launch, the oldest opened let go first. */
const KEPT_TRANSCRIPTS = 40;

/** How many workers' transcripts keep theirs across a launch behind Instant surfaces, the oldest opened let go first. */
const KEPT_WORKER_TRANSCRIPTS = 20;

/** The most one worker's kept transcript may come to, in characters of JSON, one past it kept not at all: half an agent's own, so the workers kept together come to no more than about 5 MB of the store's one total, and never crowd out the reads a window draws first. */
const KEPT_WORKER_CHARACTERS = 256 * 1024;

/**
 * The most one transcript's kept page may come to, in characters of JSON:
 * twice a kept answer's room, since a newest page of 50 messages, cut as a
 * window reads them, came to 136 KB at the median and 299 KB at p90 over
 * Managers on Dec 2, 2026, and a page past it is kept not at all; every
 * kept answer together still stands under the store's one total.
 */
const KEPT_TRANSCRIPT_CHARACTERS = 512 * 1024;

/**
 * How far the older pages a reader scrolled to are kept behind Instant
 * surfaces, in characters of JSON of the messages kept: older pages are
 * kept while the newest page and they come to no more, so a median newest
 * page keeps about one more page, and every kept transcript together stays
 * near what the newest pages alone came to.
 */
const KEPT_OLDER_CHARACTERS = 256 * 1024;

/**
 * How many messages past the newest page told a kept window may hold and
 * still keep its cursor: a launch that reads on from the cursor reads no
 * newest page, so the window grows past the last place it may be cut with a
 * cursor below it; past this many the cursor is let go, so the next launch
 * reads the newest page and the window may be cut there again.
 */
const KEPT_CURSOR_MESSAGES = 2 * AGENT_BOUNDS.NEWEST_PAGE;

/** The characters of JSON a message comes to as it is kept, which the older pages kept are counted in. */
function keptSize(message: AgentTranscriptMessage): number {
  return JSON.stringify(message).length;
}

/**
 * What an agent's own transcript keeps across a launch: its newest page
 * whole and the messages told after it, and where older than them is read
 * below, never its cursor, its word on the agent, or the messages on their
 * way, which the local database keeps apart (`keptRun` with no room for
 * older pages). Note that it keeps from the newest page's first message, so
 * what it keeps runs unbroken, above every gap, and names the very place
 * older than it is read, so a launch after that lays a newest page past it
 * can still read back past it; and that a window past a kept answer's room
 * is kept not at all (`KEPT_TRANSCRIPT_CHARACTERS`), so a launch then draws
 * the page whole as it lands rather than part of it first.
 */
function keptMessages(transcript: AppTranscript): AgentOlderAnswer {
  const { rows, before } = keptRun(logOf(transcript), 0, keptSize);

  return { messages: rows, ...(before === undefined ? undefined : { before }) };
}

const { messages: _messages, cursor: _cursor, ...wordFields } = agentMessagesAnswerSchema.fields;

/** What a transcript keeps across a launch behind Instant surfaces (`keptLog`). */
const keptLogSchema = Schema.Struct({
  messages: agentOlderAnswerSchema.fields.messages,
  before: agentOlderAnswerSchema.fields.before,
  cursor: Schema.optionalKey(agentCursorSchema),
  word: Schema.optionalKey(Schema.Struct(wordFields)),
  starts: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ from: Schema.String, before: Schema.optionalKey(agentBeforeSchema) }),
    ),
  ),
});

type KeptLog = typeof keptLogSchema.Type;

/**
 * What a transcript keeps across a launch behind Instant surfaces: its run
 * as `keptMessages` keeps it and the older pages under it as far as
 * `KEPT_OLDER_CHARACTERS` allows (`keptRun`), with where each page in it
 * began, and its word on the agent, its status, queue, and usage among it,
 * as the service last answered them, so a launch draws them with the
 * messages. Note that its cursor is kept beside its word only while the
 * newest page told stands within `KEPT_CURSOR_MESSAGES` of its end, so a
 * launch reads on from the cursor, which keeps no newest page, only until
 * the window may no longer be cut near its end.
 */
function keptLog({ cursor, word, ...transcript }: AppTranscript): KeptLog {
  const run = keptRun(logOf(transcript), KEPT_OLDER_CHARACTERS, keptSize);
  const newest = run.starts?.[0]?.from;
  const past = run.rows.length - run.rows.findIndex((message) => message.id === newest);
  const cut = newest === undefined || past > KEPT_CURSOR_MESSAGES;

  return {
    messages: run.rows,
    ...(run.before === undefined ? undefined : { before: run.before }),
    ...(run.starts === undefined ? undefined : { starts: run.starts }),
    ...(word === undefined ? undefined : { word: keptWord(word) }),
    ...(cursor === undefined || word === undefined || cut ? undefined : { cursor }),
  };
}

/** A transcript's word on the agent as it is kept: all it said, never whether it was caught up or the queue revision it was read at, which a launch reads anew. */
function keptWord({
  caughtUp: _caughtUp,
  queueRevision: _queueRevision,
  ...said
}: NonNullable<AppTranscript["word"]>): NonNullable<KeptLog["word"]> {
  return said;
}

/** A transcript kept behind Instant surfaces laid back as a window that read no page, its word not yet caught up, which a follow reads on from its cursor where it kept one (`reopened`). */
function loggedTranscript({ messages, before, starts, cursor, word }: KeptLog): AppTranscript {
  return {
    messages,
    pages: 0,
    ...(before === undefined ? undefined : { before }),
    ...(starts === undefined ? undefined : { starts }),
    ...(cursor === undefined ? undefined : { cursor }),
    ...(word === undefined ? undefined : { word: { ...word, caughtUp: false } }),
  };
}

/** The key a worker's transcript is kept under: its agent and its call, as one string, since the store keys each kept answer by one. */
function keptWorkerKeyOf({ agentId, callId }: TranscriptKey): string {
  return JSON.stringify([agentId, callId]);
}

/**
 * Each transcript a window opened, its newest messages kept in `store`
 * across a launch and laid back as a window that read no page, which the
 * newest page read joins onto (`toldTranscript`). Note that while Instant
 * surfaces is off (`instant`) an agent's own transcript keeps its messages
 * alone and a worker's keeps nothing, as before it, and that while it is on
 * each keeps its cursor, its word, and its older pages too (`keptLog`),
 * under reads of their own, so turning it either way never draws one the
 * other kept; a copy let go goes from both.
 */
export function keptTranscripts(
  store: HeldKeptStore,
  instant: () => boolean,
): HeldKept<TranscriptKey, AppTranscript> {
  const kept = keptHeld(store, {
    read: "transcript",
    // Note that version 3 lets go of a window an earlier build kept without where older than it is read, which a gap laid over it would leave unreadable.
    version: 3,
    entries: KEPT_TRANSCRIPTS,
    characters: KEPT_TRANSCRIPT_CHARACTERS,
    keyOf: (agentId: string) => agentId,
    schema: agentOlderAnswerSchema,
    keptOf: keptMessages,
    rowsOf: ({ messages, before }): AppTranscript => ({
      messages,
      pages: 0,
      ...(before === undefined ? undefined : { before }),
    }),
  });

  const logged = (
    read: string,
    entries: number,
    characters: number,
    keyOf: (key: TranscriptKey) => string,
  ) =>
    keptHeld(store, {
      read,
      version: 1,
      entries,
      characters,
      keyOf,
      schema: keptLogSchema,
      keptOf: keptLog,
      rowsOf: loggedTranscript,
    });

  const own = logged(
    "transcriptLog",
    KEPT_TRANSCRIPTS,
    KEPT_TRANSCRIPT_CHARACTERS,
    (key) => key.agentId,
  );

  const worker = logged(
    "workerTranscript",
    KEPT_WORKER_TRANSCRIPTS,
    KEPT_WORKER_CHARACTERS,
    keptWorkerKeyOf,
  );

  const loggedOf = (key: TranscriptKey) => (key.callId === undefined ? own : worker);

  return {
    loaded: (key) =>
      Effect.suspend(() => {
        if (instant()) return loggedOf(key).loaded(key);

        return key.callId === undefined ? kept.loaded(key.agentId) : Effect.undefined;
      }),
    keep: (key, rows) =>
      Effect.suspend(() => {
        if (instant()) return loggedOf(key).keep(key, rows);

        return key.callId === undefined ? kept.keep(key.agentId, rows) : Effect.void;
      }),
    forget: (key) =>
      Effect.andThen(
        loggedOf(key).forget(key),
        key.callId === undefined ? kept.forget(key.agentId) : Effect.void,
      ),
  };
}

/** Whether a transcript's read says the account no longer reaches it, which lets go of what the device kept of it at once (`heldSlice`'s `denied`). */
export function transcriptDenied(rows: AppTranscript): boolean {
  return rows.failure?.failure === AGENT_CALL_FAILURE.NOT_FOUND;
}

/** `held` with a page read into one of its gaps laid inside it (`withGapPage`), all else it holds as it stood. */
export function transcriptGapPage(
  held: AppTranscript,
  gap: AppTranscriptGap,
  page: AgentOlderAnswer,
): AppTranscript {
  return withLog(held, withGapPage(logOf(held), gap, pageOf(page)));
}

/**
 * `held` with an older page read below `before` laid on it: inside the gap
 * read below `before` where one is, else before its messages
 * (`withOlderPage`); none where neither its messages nor a gap begin at
 * `before` any longer, as once a newer page took their place, so the page
 * leaves no gap.
 */
export function olderPageLaid(
  held: AppTranscript | undefined,
  before: string,
  page: AgentOlderAnswer,
): AppTranscript | undefined {
  if (held === undefined) return undefined;
  const gap = held.gaps?.find((each) => each.before === before);

  if (gap !== undefined) return transcriptGapPage(held, gap, page);
  const log = withOlderPage(logOf(held), before, pageOf(page));

  return log === undefined ? undefined : withLog(held, log);
}

/**
 * The window a follow reads on from where the slice still holds one, as a
 * window let go lately left it: its messages, cursor, and word as one
 * newest page; none where it holds no cursor, so the follow reads the
 * newest page. Note that what it holds is laid anew as not yet caught up
 * and no longer failed, since the follow reads it again.
 */
function reopened(held: HeldTranscript): Effect.Effect<Option.Option<AgentNewestAnswer>> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows === undefined) return Effect.succeed(Option.none());
    const { failure, ...standing } = rows;
    const word = standing.word === undefined ? undefined : { ...standing.word, caughtUp: false };

    const laid =
      failure !== undefined || rows.word?.caughtUp === true
        ? held.answered(word === undefined ? standing : { ...standing, word })
        : Effect.void;

    if (standing.cursor === undefined || word === undefined) return Effect.as(laid, Option.none());
    const { caughtUp: _caughtUp, queueRevision: _revision, ...said } = word;

    return Effect.as(
      laid,
      Option.some({
        ...said,
        messages: standing.messages,
        cursor: standing.cursor,
        ...(standing.before === undefined ? undefined : { before: standing.before }),
      }),
    );
  });
}

/** The window held, with a page past its cursor joined on by id: the page's word on the agent, its cursor, and the held window's `before`. */
function joinedWindow(
  window: AgentNewestAnswer,
  answer: TranscriptNowAnswer | AgentMessagesAnswerView,
): AgentNewestAnswer {
  const read = windowsPage(answer);

  if ("failure" in read) return window;

  return {
    ...read,
    messages: applyMessagesPage(window.messages, read.messages),
    ...(window.before === undefined ? undefined : { before: window.before }),
  };
}

/** `held` with no cursor to read on from, so a follow after it reads the newest page. */
function forgetCursor(held: HeldTranscript): Effect.Effect<void> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows?.cursor === undefined) return Effect.void;
    const { cursor: _cursor, ...rest } = rows;

    return held.redrawn(rest);
  });
}

/**
 * `held` as no follow stands on it any longer: what it holds is no longer
 * known to be caught up, so a window that holds it again waits on the next
 * follow's page, while one holding it beside a follow that stands reads its
 * word as caught up at once.
 */
function letGo(held: HeldTranscript): Effect.Effect<void> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows?.word?.caughtUp !== true) return Effect.void;

    return held.redrawn({ ...rows, word: { ...rows.word, caughtUp: false } });
  });
}

/**
 * The transcript followed until interrupted, each page laid on what the
 * windows hold of it (`held`) as it is read: where they hold a window to
 * read on from, it stands drawn and nothing is read before the page past
 * its cursor, and otherwise the newest page is read beside the
 * transcript's live read; then the page past that one's cursor at once,
 * still beside the live read, and again once the live read's first rows
 * land, the next at once while the last came back full, and
 * otherwise once the turns, titles, workers, queue, or launch move, or the
 * clock reaches the edge the service named; meanwhile each message the
 * window's rows draw anew is told at once, beside what the last page said
 * of the agent, as caught up. A follow waits on nothing else before its live
 * read stands, so a live read refused or never answered still ends it as
 * below. A held cursor the service refuses is let go
 * for the newest page, as a follow holding nothing opens with. One the
 * account does not reach is told not found, which ends the follow and
 * drops what was held of it, as does a live read the service stopped
 * answering or that stopped for good, told as a page that could not be read
 * and let go, so a follow after it reads anew; a page the service did not
 * answer is told as such and read again after `resealWait`, doubling while
 * the pages go unanswered in a row, or as soon as the service answers again.
 * A follow interrupted, let go or closed, leaves what it held no longer
 * caught up (`letGo`).
 */
export function followTranscript<Key>(
  follows: TranscriptFollows<Key>,
  key: Key,
  reads: TranscriptReads,
  held: HeldTranscript,
  drawsGaps: boolean,
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      // Note that a follow let go says its transcript is no longer caught up, so caught up on the slice means a follow stands and has read to the end.
      yield* Effect.addFinalizer(() => letGo(held));
      /** The queue revision the last page read past a cursor was read at, which its queue is at least as new as, and every page told after it carries. */
      let revision: number | undefined;
      const followedAt = yield* Clock.currentTimeMillis;
      const stalls = Option.getOrUndefined(yield* Effect.serviceOption(PlatformLoopStalls));
      /** The follow's newest page's read, once it was laid, which every page read after it carries. */
      let newest: AppTranscriptNewestRead | undefined;

      // Note that a page that could not be read is laid over what stands as it stood, a window kept from an earlier launch still kept, while one the account no longer reaches is the service's word and replaces it (`keptTranscripts`' `denied`).
      const tell = (page: AgentTranscriptPage, read?: AppTranscriptRead) =>
        Effect.suspend(() => {
          const told = toldTranscript(held.rows(), page, revision, read, drawsGaps);

          return "failure" in page && page.failure !== AGENT_CALL_FAILURE.NOT_FOUND
            ? held.redrawn(told)
            : held.answered(told);
        });

      /** A page read now: what the service answered, and the read's times as it is laid, with the longest the process stood still since the follow began, where its platform hears that, and the newest page's read before it. */
      const timed = <Answer>(read: Effect.Effect<Answer>) =>
        Effect.gen(function* () {
          const askedAt = yield* Clock.currentTimeMillis;

          // Note that the wait on the live read's first rows ends as the first read past the newest page is asked, not as one asked again after it failed.
          if (newest !== undefined && newest.pastAskedAt === undefined) {
            newest = { ...newest, pastAskedAt: askedAt };
          }

          const answer = yield* read;

          const answeredAt = yield* Clock.currentTimeMillis;

          const laid = Effect.map(Clock.currentTimeMillis, (laidAt): AppTranscriptRead => {
            const stalledMs = stalls?.worstWithin(followedAt, laidAt);

            return {
              followedAt,
              askedAt,
              answeredAt,
              laidAt,
              ...(stalledMs === undefined ? undefined : { stalledMs }),
              ...(newest === undefined ? undefined : { newest }),
            };
          });

          return { answer, laid };
        });

      let toldNotFound = false;

      const readNewest = Effect.suspend(() => {
        const again = resealing();

        const once = Effect.gen(function* () {
          const { answer, laid } = yield* timed(reads.newest());

          if (!("failure" in answer)) {
            const read = yield* laid;
            yield* tell({ ...answer, newest: true, caughtUp: false }, read);
            const { askedAt, answeredAt, laidAt } = read;
            newest = { askedAt, answeredAt, laidAt };

            return answer;
          }

          toldNotFound = answer.failure === AGENT_CALL_FAILURE.NOT_FOUND;
          yield* tell(answer);

          return answer;
        });

        return once.pipe(
          // Note that a newest page the service keeps not answering is asked for again as the live read is (`resealing`), and then ends the follow on the failure told, so the window offers Try again.
          Effect.repeat(
            Schedule.passthrough(
              followBackoffWhile(
                (answer: Effect.Success<ReturnType<TranscriptReads["newest"]>>) =>
                  "failure" in answer && unanswered(answer) && again(answer),
              ),
            ),
          ),
        );
      });

      /** Whether what the slice holds is a window a launch before kept, which no page told this session (`keptTranscripts`). */
      const fromKept = held.rows()?.pages === 0;
      // Note that a window held stands drawn before the service is asked anything, so the window draws it with no round trip; one holding nothing reads the newest page beside the live read, not after it, its cursor what makes following on from it safe.
      const recalled = yield* reopened(held);
      const opening = Option.isSome(recalled) ? undefined : yield* Effect.forkScoped(readNewest);
      const sealing = yield* Effect.forkScoped(Effect.result(RcMap.get(follows, key)));

      /**
       * The live read refused or never answered, told as it comes, which ends
       * the follow whatever page is being read meanwhile (`race` below);
       * never where the live read stands.
       */
      const refusal = Effect.gen(function* () {
        const sealed = yield* Fiber.join(sealing);

        if (Result.isSuccess(sealed) && sealed.success.kind === LIVE_STATE.LIVE) {
          return yield* Effect.never;
        }

        if (opening !== undefined) yield* Fiber.interrupt(opening);

        if (Result.isFailure(sealed)) {
          yield* RcMap.invalidate(follows, key);

          return yield* tell(unansweredPage(sealFacts(sealed.failure)));
        }

        // Note that not found drops what was held of the transcript, so a follow after it reads anew.
        if (!toldNotFound) yield* tell({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      });

      /** The live read's state once its first read stands; a refused one is waited on for ever, since its refusal ends the follow. */
      const standing = Effect.flatMap(Fiber.join(sealing), (sealed) =>
        Result.isSuccess(sealed) && sealed.success.kind === LIVE_STATE.LIVE
          ? Effect.succeed(sealed.success.state)
          : Effect.never,
      );

      const following = Effect.gen(function* () {
        const opened =
          opening === undefined
            ? recalled
            : yield* Effect.map(Fiber.join(opening), (newest) =>
                "failure" in newest ? Option.none() : Option.some(newest),
              );

        // Note that a follow whose first page could not be read ends once the live read stands, or is refused.
        if (Option.isNone(opened)) {
          yield* standing;

          return;
        }

        /** What the window was told, as one newest page: its cursor is where the next read follows on from. */
        let window = opened.value;
        // Whether the next read is the first past a held cursor, which falls back to the newest page where it is refused.
        let fromHeld = Option.isSome(recalled);

        /**
         * Each message told: as it was told, the journal revision that copy is
         * known to stand at or past, none where unknown, and whether a page or
         * the rows told it. Note that the journal revision is what orders a
         * page against the rows, because a page and the rows beside it may
         * each have read a message the other has not, and every change to a
         * message past a revision counts the revision up: a page is at least as
         * new as its cursor's revision, and the rows as the revision delivered
         * beside them.
         */
        const told = new Map<
          string,
          { readonly said: string; readonly at: number | undefined; readonly paged: boolean }
        >();

        /** A page's messages to tell, read at its cursor's revision: every one but those the rows drew at a later revision. */
        const heardPaged = (messages: readonly AgentTranscriptMessage[], cursor: string) => {
          const at = Number(cursorParts(cursor).revision);

          return messages.filter((message) => {
            const was = told.get(message.id);

            if (was !== undefined && !was.paged && was.at !== undefined && was.at > at)
              return false;
            told.set(message.id, { said: canonical(message), at, paged: true });

            return true;
          });
        };

        /** The rows' messages to tell: every one drawn otherwise than it was told, but those a page told at the rows' revision or later. */
        const heardDrawn = ({ messages, revision }: Drawn) =>
          messages.filter((message) => {
            const said = canonical(message);
            const was = told.get(message.id);

            if (was?.said === said) return false;

            const pagedLater =
              was?.paged === true &&
              was.at !== undefined &&
              revision !== undefined &&
              was.at >= revision;

            if (pagedLater) return false;
            told.set(message.id, { said, at: revision, paged: false });

            return true;
          });

        heardPaged(window.messages, window.cursor);

        /** The rows' messages not yet told, beside what the last page said of the agent; the cursor moves past them where they follow on from it. */
        const tellDrawn = (page: AgentTranscriptPage, state: TranscriptState) =>
          Effect.gen(function* () {
            if (state.kind !== LIVE_STATE.STANDING || "failure" in page) return;
            const drawn = heardDrawn(state.drawn);
            const past = pastHeld(drawn, state.drawn.messages, window.messages);
            // Note that a message older than the window that an older page laid on the transcript shown, such as a journal still streaming just past the newest page, is told as it moves, though the window never joins it.
            const shown = new Set(held.rows()?.messages.map((message) => message.id));

            const fresh = drawn.filter(
              (message) => past.includes(message) || shown.has(message.id),
            );

            if (fresh.length === 0) return;
            const { seq, revision } = cursorParts(window.cursor);

            // Note that the cursor moves only where the window holds every message past it, so a read past it misses none.
            const cursor =
              state.drawn.lowest <= seq + 1 && state.drawn.highest > seq
                ? `${state.drawn.highest}:${revision}`
                : window.cursor;

            // Note that a line of the developer's no turn has taken yet puts the agent to work, as the service reads
            // it (`agentStatusAt`), so it is told running rather than under the last page's word for a turn
            // it follows, which would draw that turn's end beneath it.
            const opens = fresh.some((message) => state.drawn.awaiting.has(message.id));
            yield* tell({
              ...page,
              ...(opens ? { status: AGENT_STATUS.RUNNING } : undefined),
              messages: fresh,
              cursor,
              caughtUp: true,
            });
            window = { ...window, messages: applyMessagesPage(window.messages, past), cursor };
          });

        /** The live read's state, once its first read stands; none before. */
        let live: SubscriptionRef.SubscriptionRef<TranscriptState> | undefined;

        /** The live read's state, waited for where it does not stand yet, which a follow does before it waits on anything else. */
        const liveRead = Effect.gen(function* () {
          if (live !== undefined) return live;
          live = yield* standing;

          return live;
        });

        /** The live read's first rows landed, which a page read past the cursor then misses nothing written before. */
        const firstRows = Effect.flatMap(liveRead, (stood) =>
          SubscriptionRef.changes(stood).pipe(
            Stream.filter(movedFrom({ kind: LIVE_STATE.WAITING })),
            Stream.runHead,
          ),
        );

        // Note that a window held is read past its cursor at once, beside the live read's first read rather than after it, so it is caught up a round trip sooner; once the live read stands, the page past the cursor is read again as its first rows land, which misses nothing written meanwhile. A newest page was read just now up to its cursor, so a read past it at once would answer nearly nothing the read as the first rows land does not, and is not asked.
        let wake: Effect.Effect<unknown> = Option.isSome(recalled) ? Effect.void : firstRows;

        /** The last page told, whose word on the agent the rows drawn beside the next read are told with; none before the first. */
        let last: AgentTranscriptPage | undefined;
        // Note that the wait before reading again after an unanswered page doubles while they go unanswered in a row, and counts from the first again once one is answered.
        let unansweredInRow = 0;

        const readAgain = () => {
          unansweredInRow += 1;

          return waitOrRegained(resealWait(unansweredInRow));
        };

        /**
         * The newest page read in place of reading on from the window, as a
         * rewind or a kept window far behind asks, and followed on from,
         * `forgetsTold` letting go of what the window told; false where the
         * account no longer reaches the agent, which ends the follow, and a
         * page that could not be read waited out before reading again.
         */
        const readNewestInstead = (forgetsTold: boolean) =>
          Effect.gen(function* () {
            const newest = yield* readNewest;

            if ("failure" in newest) {
              if (newest.failure === AGENT_CALL_FAILURE.NOT_FOUND) return false;

              yield* liveRead;
              wake = readAgain();

              return true;
            }

            unansweredInRow = 0;
            window = newest;

            if (forgetsTold) told.clear();
            heardPaged(newest.messages, newest.cursor);
            wake = Effect.void;

            return true;
          });

        while (true) {
          yield* wake;

          const following = live;

          const was: TranscriptState =
            following === undefined
              ? { kind: LIVE_STATE.WAITING }
              : yield* SubscriptionRef.get(following);

          if (was.kind === LIVE_STATE.BROKEN) {
            yield* RcMap.invalidate(follows, key);

            return yield* tell(unansweredPage(was.cause));
          }

          // Note that the rows drawn while the page is read go on being told beside it, because a
          // turn that starts moves the turns and the reply's first words land with it; the page
          // then tells only what it read at least as new as they drew (`heardPaged`).
          const lastTold = last;

          const besideRead =
            lastTold === undefined || following === undefined
              ? Effect.void
              : SubscriptionRef.changes(following).pipe(
                  Stream.runForEach((now) => tellDrawn(lastTold, now)),
                );

          const { answer, laid } = yield* Effect.scoped(
            Effect.andThen(Effect.forkScoped(besideRead), timed(reads.after(window.cursor))),
          );

          // Note that a held cursor the service refuses, gone or stale, is let go untold, and the follow opens on the newest page as one holding nothing does; the window joins it or takes it in place of what it drew.
          if (fromHeld && unanswered(answer)) {
            yield* forgetCursor(held);
            const newest = yield* readNewest;

            if ("failure" in newest) {
              if (newest.failure === AGENT_CALL_FAILURE.NOT_FOUND) return;

              // Note that a service that answers neither read is down rather than refusing the cursor, so the follow stays and tries both again, as any page it did not answer is read again.
              yield* liveRead;
              wake = readAgain();
              continue;
            }

            fromHeld = false;
            unansweredInRow = 0;
            window = newest;
            heardPaged(newest.messages, newest.cursor);
            wake = Effect.void;
            continue;
          }

          // Note that a page read at another rewind than the window's says messages the window holds were dropped, which a join would keep, so the newest page is read in its place.
          if (!("failure" in answer) && (answer.rewound ?? 0) !== (window.rewound ?? 0)) {
            fromHeld = false;

            if (!(yield* readNewestInstead(true))) return;
            continue;
          }

          const firstPast = fromHeld;
          fromHeld = false;
          // Note that whether the page is caught up is the whole page's word, before what it read older than the rows is left out.
          const whole = toldPage(answer);
          const fresh = "failure" in answer ? [] : heardPaged(answer.messages, answer.cursor);
          const shown = "failure" in answer ? answer : { ...answer, messages: fresh };
          const page = "failure" in whole ? whole : { ...whole, messages: fresh };

          if (was.kind === LIVE_STATE.STANDING) revision = was.drawn.queueRevision;
          yield* tell(page, "failure" in page ? undefined : yield* laid);
          last = page;

          if ("failure" in answer) {
            if (answer.failure === AGENT_CALL_FAILURE.NOT_FOUND) return;

            yield* liveRead;
            wake = readAgain();
            continue;
          }

          unansweredInRow = 0;
          window = joinedWindow(window, shown);

          // Note that a window a launch before kept whose first page past its cursor comes back full stands far behind, so the newest page is read next and joined on as any is, the messages between a gap, rather than every page between.
          if (fromKept && firstPast && answer.messages.length >= AGENT_BOUNDS.MESSAGES_PAGE) {
            if (!(yield* readNewestInstead(false))) return;
            continue;
          }

          // Note that a full page is followed by the next at once, and a short one is caught up, with no empty page read to say so.
          if (answer.messages.length >= AGENT_BOUNDS.MESSAGES_PAGE) {
            wake = Effect.void;
            continue;
          }

          // Note that a page read before the live read stood is read again once its first rows land, since what was written between the two is in neither.
          if (following === undefined) {
            wake = firstRows;
            continue;
          }

          const moved = SubscriptionRef.changes(following).pipe(
            Stream.takeUntil(movedFrom(was)),
            Stream.runForEach((now) => tellDrawn(page, now)),
          );

          const wakeIn = "holds" in answer && answer.holds ? answer.wakeIn : undefined;
          wake =
            wakeIn === undefined
              ? moved
              : Effect.race(moved, Effect.sleep(Duration.millis(wakeIn)));
        }
      });

      // Note that the race is won by the first side to succeed, so a follow cut short as the refusal stops its newest page still lets the refusal be told.
      return yield* Effect.race(following, refusal);
    }),
  );
}
