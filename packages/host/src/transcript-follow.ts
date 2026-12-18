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
  agentMessagesAnswerSchema,
  agentOlderAnswerSchema,
  applyMessagesPage,
  movedLater,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT, type TranscriptNowAnswer } from "@repo/features/live-wire";
import {
  joinedWindowRows,
  keptWindowMessages,
  type WindowMessages,
} from "@repo/features/transcript-window";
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
import {
  type AppTranscript,
  type AppTranscriptGap,
  type AppTranscriptNewestRead,
  type AppTranscriptRead,
  LIVE_SEAL_ERROR,
  type LiveSealError,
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
  firstReadOf,
  followBackoffWhile,
  LIVE_STATE,
  type LiveState,
  resealWait,
  type SealedRead,
  waitOrRegained,
} from "./live-follow.js";

export const HELD_TRANSCRIPTS = 8;

export const HELD_BYTES = 4 * 1024 * 1024;

export const HELD_BYTES_EACH = HELD_BYTES / 4;

const IDLE = Duration.seconds(30);

const RESEALS = 4;

const SERVER_STATUS = 500;

function noAnswer(facts: FailureFacts | undefined): boolean {
  if (facts === undefined) return false;

  return facts.fault === CALL_FAULT.NETWORK || noAnswer(facts.cause);
}

function gateShut(facts: FailureFacts | undefined): boolean {
  if (facts === undefined) return false;

  return facts._tag === FAILURE_FACT.GATE_CLOSED || gateShut(facts.cause);
}

function servedFault(facts: FailureFacts | undefined): boolean {
  if (facts === undefined) return false;

  return (facts.status ?? 0) >= SERVER_STATUS || servedFault(facts.cause);
}

function sealErrorOf(failed: Failed): LiveSealError {
  if (gateShut(failed.cause)) return LIVE_SEAL_ERROR.CLOSED;

  if (noAnswer(failed.cause)) return LIVE_SEAL_ERROR.NETWORK;

  return servedFault(failed.cause) ? LIVE_SEAL_ERROR.SERVER : LIVE_SEAL_ERROR.REFUSED;
}

function resealing(): (failed: Failed) => boolean {
  let refused = 0;

  return (failed) => {
    if (noAnswer(failed.cause)) return true;
    refused += 1;

    return refused <= RESEALS;
  };
}

interface SealTally {
  readonly attempts: number;
  readonly error?: LiveSealError;
}

class SealUnanswered extends Data.TaggedError("SealUnanswered")<{
  readonly failure: string;
  readonly cause?: FailureFacts;
  readonly tally: SealTally;
}> {}

interface Sealed {
  readonly answer: Option.Option<AgentTranscriptLiveAnswer>;
  readonly tally: SealTally;
}

export class TranscriptKey extends Data.Class<{
  readonly agentId: string;
  readonly callId: string | undefined;
}> {}

interface Drawn {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly lowest: number;
  readonly highest: number;
  readonly revision: number | undefined;
  readonly awaiting: ReadonlySet<string>;
  readonly queueRevision: number | undefined;
}

export type TranscriptState = LiveState<
  { readonly digest: string; readonly drawn: Drawn },
  { readonly cause: FailureFacts }
>;

interface LiveTimes {
  sealedAt?: number;
  rowsAt?: number;
  tally?: SealTally;
}

type Standing =
  | {
      readonly kind: typeof LIVE_STATE.LIVE;
      readonly state: SubscriptionRef.SubscriptionRef<TranscriptState>;
      readonly tally?: SealTally;
    }
  | { readonly kind: typeof LIVE_STATE.REFUSED; readonly tally: SealTally };

interface Failed {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface TranscriptFollowDependencies<Key = TranscriptKey> {
  readonly seal: (
    key: Key,
    poll: boolean,
    userId: string,
    after?: string,
    cursor?: string,
  ) => Effect.Effect<AgentTranscriptLiveAnswer | Failed>;
  readonly accountId: () => string | undefined;
  readonly refused?: (key: Key) => Effect.Effect<void>;
  readonly borrowed?: (
    key: Key,
  ) => Option.Option<
    Effect.Effect<SubscriptionRef.SubscriptionRef<TranscriptState>, never, Scope.Scope>
  >;
}

export type TranscriptFollows<Key = TranscriptKey> = RcMap.RcMap<Key, Standing, SealUnanswered>;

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
    reactions: rows.reactions ?? [],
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

function canonical<Value>(value: Value): string {
  return JSON.stringify(value, (_key, held: WireBoundaryInput) =>
    Predicate.isObject(held)
      ? Object.fromEntries(
          Object.entries(held).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : held,
  );
}

function drawnOf(rows: AgentTranscriptLiveRows, windowMessagesOf: WindowMessages): Drawn {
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

const NO_WINDOW_MESSAGES: WindowMessages = () => [];

export function transcriptStood(rows: AgentTranscriptLiveRows): TranscriptState {
  return {
    kind: LIVE_STATE.STANDING,
    digest: digestOf(rows),
    drawn: drawnOf(rows, NO_WINDOW_MESSAGES),
  };
}

type CursorPartsResult = { readonly seq: number; readonly revision: string };

function cursorParts(cursor: string): CursorPartsResult {
  const [seq = "0", revision = "0"] = cursor.split(":");

  return { seq: Number(seq), revision };
}

function followedRead(sealed: AgentTranscriptLiveAnswer): SealedRead<string> {
  const { messages: _messages, ...queries } = sealed.queries;

  return { url: sealed.url, queries };
}

function followedAnswer<Failure extends Failed>(answer: AgentTranscriptLiveAnswer | Failure) {
  return "failure" in answer ? answer : followedRead(answer);
}

function polledAnswer(answer: AgentTranscriptLiveAnswer | Failed, stands: boolean) {
  if (!stands || !("failure" in answer) || answer.failure !== LIVE_SIGNED_OUT.failure) {
    return followedAnswer(answer);
  }

  return { failure: AGENT_CALL_FAILURE.UNANSWERED };
}

function sealedOf(
  seal: (
    poll: boolean,
    after?: string,
    cursor?: string,
  ) => Effect.Effect<AgentTranscriptLiveAnswer | Failed>,
): Effect.Effect<Sealed, SealUnanswered> {
  const again = resealing();
  let attempts = 0;
  let error: LiveSealError | undefined;
  const tally = (): SealTally => (error === undefined ? { attempts } : { attempts, error });

  const first = seal(false, undefined, AGENT_CURSOR_START);

  return Effect.andThen(
    Effect.sync(() => {
      attempts += 1;
    }),
    first,
  ).pipe(
    Effect.flatMap((answer) => {
      if (!("failure" in answer)) {
        return Effect.succeed({ answer: Option.some(answer), tally: tally() });
      }

      if (
        answer.failure === AGENT_CALL_FAILURE.NOT_FOUND ||
        answer.failure === LIVE_SIGNED_OUT.failure
      ) {
        return Effect.succeed({ answer: Option.none(), tally: tally() });
      }

      const { failure, cause } = answer;
      error = sealErrorOf(answer);

      return Effect.fail(
        new SealUnanswered(
          cause === undefined ? { failure, tally: tally() } : { failure, cause, tally: tally() },
        ),
      );
    }),
    Effect.retry(followBackoffWhile((unsealed: SealUnanswered) => again(unsealed))),
  );
}

export function transcriptFollows<Key = TranscriptKey>(
  dependencies: TranscriptFollowDependencies<Key>,
): Effect.Effect<TranscriptFollows<Key>, never, Scope.Scope> {
  return RcMap.make({
    idleTimeToLive: IDLE,
    lookup: (key: Key) =>
      Effect.gen(function* () {
        const borrowed = dependencies.borrowed?.(key) ?? Option.none();

        if (Option.isSome(borrowed)) {
          return { kind: LIVE_STATE.LIVE, state: yield* borrowed.value } as const;
        }

        const userId = dependencies.accountId();

        const seal = (
          poll: boolean,
          after?: string,
          cursor?: string,
        ): Effect.Effect<AgentTranscriptLiveAnswer | Failed> =>
          userId === undefined
            ? Effect.succeed(LIVE_SIGNED_OUT)
            : Effect.tap(dependencies.seal(key, poll, userId, after, cursor), (answer) =>
                "failure" in answer && answer.failure === AGENT_CALL_FAILURE.NOT_FOUND
                  ? (dependencies.refused?.(key) ?? Effect.void)
                  : Effect.void,
              );

        const { answer: first, tally } = yield* sealedOf(seal);

        if (Option.isNone(first)) return { kind: LIVE_STATE.REFUSED, tally } as const;

        const state = yield* SubscriptionRef.make<TranscriptState>({ kind: LIVE_STATE.WAITING });
        const windowMessagesOf = keptWindowMessages();
        yield* Effect.forkScoped(
          Stream.runForEach(
            decodedLiveRows(
              {
                poll: (after, cursor) =>
                  Effect.map(seal(true, after, cursor), (answer) =>
                    polledAnswer(answer, dependencies.accountId() === userId),
                  ),
              },
              firstReadOf(followedRead(first.value)),
              AGENT_TRANSCRIPT_READ.rows,
              joinedWindowRows,
            ),
            (decoded) =>
              SubscriptionRef.set(state, {
                kind: LIVE_STATE.STANDING,
                digest: digestOf(decoded),
                drawn: drawnOf(decoded, windowMessagesOf),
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

        return { kind: LIVE_STATE.LIVE, state, tally } as const;
      }),
  });
}

export function windowsPage(
  answer: TranscriptNowAnswer | AgentMessagesAnswerView,
): AgentMessagesAnswerView {
  if (!("holds" in answer)) return answer;
  const { holds: _holds, wakeIn: _wakeIn, ...page } = answer;

  return page;
}

function toldPage(answer: TranscriptNowAnswer | AgentMessagesAnswerView): AgentTranscriptPage {
  const page = windowsPage(answer);

  if ("failure" in page) return page;

  return { ...page, caughtUp: page.messages.length < AGENT_BOUNDS.MESSAGES_PAGE };
}

function movedFrom(was: TranscriptState): (state: TranscriptState) => boolean {
  return (state) =>
    state.kind !== was.kind ||
    (state.kind === LIVE_STATE.STANDING &&
      was.kind === LIVE_STATE.STANDING &&
      state.digest !== was.digest);
}

function firstMoved(
  stood: SubscriptionRef.SubscriptionRef<TranscriptState>,
): Effect.Effect<Option.Option<TranscriptState>> {
  return SubscriptionRef.changes(stood).pipe(
    Stream.filter(movedFrom({ kind: LIVE_STATE.WAITING })),
    Stream.runHead,
  );
}

function unanswered<Answer extends object>(answer: Answer): boolean {
  return "failure" in answer && answer.failure !== AGENT_CALL_FAILURE.NOT_FOUND;
}

function pageBehind(answer: TranscriptNowAnswer | AgentMessagesAnswerView): boolean {
  return !("failure" in answer) && answer.messages.length >= AGENT_BOUNDS.MESSAGES_PAGE;
}

function unansweredPage(cause: FailureFacts): AgentTranscriptPage {
  return { failure: AGENT_CALL_FAILURE.UNANSWERED, cause };
}

const toldTallies = new WeakSet<SealTally>();

function sealTold(
  tally: SealTally | undefined,
): Pick<AppTranscriptNewestRead, "liveSealAttempts" | "liveSealError"> {
  if (tally === undefined) return {};

  return tally.error === undefined
    ? { liveSealAttempts: tally.attempts }
    : { liveSealAttempts: tally.attempts, liveSealError: tally.error };
}

function sealFacts({ failure, cause }: SealUnanswered): FailureFacts {
  return {
    _tag: FAILURE_FACT.SEAL_UNANSWERED,
    code: failure,
    ...(cause === undefined ? undefined : { cause }),
  };
}

export interface TranscriptReads {
  readonly newest: () => Effect.Effect<
    AgentNewestAnswer | Extract<AgentMessagesAnswerView, { failure: unknown }>
  >;
  readonly after: (after: string) => Effect.Effect<TranscriptNowAnswer | AgentMessagesAnswerView>;
}

export interface HeldTranscript {
  readonly rows: () => AppTranscript | undefined;
  readonly answered: (rows: AppTranscript) => Effect.Effect<void>;
  readonly redrawn: (rows: AppTranscript) => Effect.Effect<void>;
}

export function heldTranscript(answers: HeldAnswers<AppTranscript>): HeldTranscript {
  return {
    rows: answers.rows,
    answered: (rows) => Effect.sync(() => answers.answered(rows)),
    redrawn: (rows) => Effect.sync(() => answers.redrawn(rows)),
  };
}

type TranscriptLog = LogWindow<AgentTranscriptMessage, string>;

export function logOf({ messages, before, gaps, starts }: AppTranscript): TranscriptLog {
  return {
    rows: messages,
    ...(before === undefined ? undefined : { before }),
    ...(gaps === undefined ? undefined : { gaps }),
    ...(starts === undefined ? undefined : { starts }),
  };
}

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

function pageOf({ messages, before }: AgentOlderAnswer): LogPage<AgentTranscriptMessage, string> {
  return before === undefined ? { rows: messages } : { rows: messages, before };
}

function toldTranscript(
  stood: AppTranscript | undefined,
  page: AgentTranscriptPage,
  queueRevision: number | undefined,
  read: AppTranscriptRead | undefined,
  drawsGaps: boolean,
): AppTranscript {
  const pages = stood?.pages ?? 0;

  if ("failure" in page) {
    if (page.failure === AGENT_CALL_FAILURE.NOT_FOUND)
      return { messages: [], pages, failure: page };

    return { ...(stood ?? { messages: [], pages }), failure: page };
  }

  const { messages, cursor, before, newest, ...said } = page;
  const held = stood === undefined ? undefined : logOf(stood);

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
            moved: movedLater,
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

const KEPT_TRANSCRIPTS = 40;

const KEPT_WORKER_TRANSCRIPTS = 20;

const KEPT_WORKER_CHARACTERS = 256 * 1024;

const KEPT_TRANSCRIPT_CHARACTERS = 512 * 1024;

const KEPT_OLDER_CHARACTERS = 256 * 1024;

const keptMessageSizes = new WeakMap<AgentTranscriptMessage, number>();

function keptSize(message: AgentTranscriptMessage): number {
  const cached = keptMessageSizes.get(message);

  if (cached !== undefined) return cached;
  const measured = JSON.stringify(message).length;
  keptMessageSizes.set(message, measured);

  return measured;
}

function fitsKeptMessages(messages: readonly AgentTranscriptMessage[], room: number): boolean {
  let size = 0;

  for (const message of messages) {
    size += keptSize(message) + 1;

    if (size > room) return false;
  }

  return true;
}

const {
  messages: _messages,
  cursor: _cursor,
  calls: _calls,
  ...wordFields
} = agentMessagesAnswerSchema.fields;

const keptLogSchema = Schema.Struct({
  messages: agentOlderAnswerSchema.fields.messages,
  before: agentOlderAnswerSchema.fields.before,
  cursor: Schema.optionalKey(agentMessagesAnswerSchema.fields.cursor),
  word: Schema.optionalKey(Schema.Struct(wordFields)),
  starts: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ from: Schema.String, before: Schema.optionalKey(agentBeforeSchema) }),
    ),
  ),
});

type KeptLog = typeof keptLogSchema.Type;

function keptLog({ word, ...transcript }: AppTranscript): KeptLog {
  const run = keptRun(logOf(transcript), KEPT_OLDER_CHARACTERS, keptSize);

  return {
    messages: run.rows,
    ...(run.before === undefined ? undefined : { before: run.before }),
    ...(transcript.cursor === undefined ? undefined : { cursor: transcript.cursor }),
    ...(run.starts === undefined ? undefined : { starts: run.starts }),
    ...(word === undefined ? undefined : { word: keptWord(word) }),
  };
}

function keptWord({
  caughtUp: _caughtUp,
  queueRevision: _queueRevision,
  calls: _calls,
  ...said
}: NonNullable<AppTranscript["word"]>): NonNullable<KeptLog["word"]> {
  return said;
}

function loggedTranscript({ messages, before, cursor, starts, word }: KeptLog): AppTranscript {
  return {
    messages,
    pages: 0,
    ...(before === undefined ? undefined : { before }),
    ...(cursor === undefined ? undefined : { cursor }),
    ...(starts === undefined ? undefined : { starts }),
    ...(word === undefined ? undefined : { word: { ...word, caughtUp: false } }),
  };
}

function keptWorkerKeyOf({ agentId, callId }: TranscriptKey): string {
  return JSON.stringify([agentId, callId]);
}

export function keptTranscripts(store: HeldKeptStore): HeldKept<TranscriptKey, AppTranscript> {
  const logged = (
    read: string,
    entries: number,
    characters: number,
    keyOf: (key: TranscriptKey) => string,
  ): HeldKept<TranscriptKey, AppTranscript> => {
    const kept = keptHeld(store, {
      read,
      version: 1,
      entries,
      characters,
      keyOf,
      schema: keptLogSchema,
      keptOf: (log: KeptLog) => log,
      rowsOf: (log: KeptLog) => log,
    });

    return {
      loaded: (key) =>
        Effect.map(kept.loaded(key), (log) =>
          log === undefined ? undefined : loggedTranscript(log),
        ),
      keep: (key, rows) =>
        Effect.suspend(() => {
          const log = keptLog(rows);

          return fitsKeptMessages(log.messages, characters)
            ? kept.keep(key, log)
            : kept.forget(key);
        }),
      forget: kept.forget,
    };
  };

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
    loaded: (key) => Effect.suspend(() => loggedOf(key).loaded(key)),
    keep: (key, rows) => Effect.suspend(() => loggedOf(key).keep(key, rows)),
    forget: (key) => Effect.suspend(() => loggedOf(key).forget(key)),
  };
}

export function transcriptDenied(rows: AppTranscript): boolean {
  return rows.failure?.failure === AGENT_CALL_FAILURE.NOT_FOUND;
}

function transcriptGapPage(
  held: AppTranscript,
  gap: AppTranscriptGap,
  page: AgentOlderAnswer,
): AppTranscript {
  return withLog(held, withGapPage(logOf(held), gap, pageOf(page)));
}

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

function reopened(held: HeldTranscript): Effect.Effect<Option.Option<AgentNewestAnswer>> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows === undefined) return Effect.succeed(Option.none());
    const { failure, ...standing } = rows;
    const word = standing.word === undefined ? undefined : { ...standing.word, caughtUp: false };
    const again = word === undefined ? standing : { ...standing, word };
    const kept = rows.pages === 0 && rows.word !== undefined;

    const laid =
      failure !== undefined || rows.word?.caughtUp === true
        ? kept
          ? held.redrawn(again)
          : held.answered(again)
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

function forgetCursor(held: HeldTranscript): Effect.Effect<void> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows?.cursor === undefined) return Effect.void;
    const { cursor: _cursor, ...rest } = rows;

    return held.redrawn(rest);
  });
}

export function heldUnanswered(held: HeldTranscript, cause: FailureFacts): Effect.Effect<void> {
  return Effect.suspend(() =>
    held.redrawn(toldTranscript(held.rows(), unansweredPage(cause), undefined, undefined, false)),
  );
}

export function letGo(held: HeldTranscript): Effect.Effect<void> {
  return Effect.suspend(() => {
    const rows = held.rows();

    if (rows?.word?.caughtUp !== true) return Effect.void;

    return held.redrawn({ ...rows, word: { ...rows.word, caughtUp: false } });
  });
}

export function followTranscript<Key>(
  follows: TranscriptFollows<Key>,
  key: Key,
  reads: TranscriptReads,
  held: HeldTranscript,
  drawsGaps: boolean,
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.addFinalizer(() => letGo(held));
      let revision: number | undefined;
      const followedAt = yield* Clock.currentTimeMillis;
      const stalls = Option.getOrUndefined(yield* Effect.serviceOption(PlatformLoopStalls));
      let newest: AppTranscriptNewestRead | undefined;
      const liveTimes: LiveTimes = {};

      const rowsLanded = Effect.map(Clock.currentTimeMillis, (at) => {
        liveTimes.rowsAt ??= at;
      });

      const tell = (page: AgentTranscriptPage, read?: AppTranscriptRead) =>
        Effect.suspend(() => {
          const told = toldTranscript(held.rows(), page, revision, read, drawsGaps);

          return "failure" in page && page.failure !== AGENT_CALL_FAILURE.NOT_FOUND
            ? held.redrawn(told)
            : held.answered(told);
        });

      const timed = <Answer>(read: Effect.Effect<Answer>) =>
        Effect.gen(function* () {
          const askedAt = yield* Clock.currentTimeMillis;

          if (newest !== undefined && newest.pastAskedAt === undefined) {
            newest = {
              ...newest,
              pastAskedAt: askedAt,
              ...(liveTimes.sealedAt === undefined
                ? undefined
                : { liveSealedAt: liveTimes.sealedAt }),
              ...(liveTimes.rowsAt === undefined ? undefined : { liveRowsAt: liveTimes.rowsAt }),
              ...sealTold(liveTimes.tally),
            };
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

      const recalled = yield* reopened(held);
      const opening = Option.isSome(recalled) ? undefined : yield* Effect.forkScoped(readNewest);

      const sealing = yield* Effect.forkScoped(
        Effect.gen(function* () {
          const sealed = yield* Effect.result(RcMap.get(follows, key));
          liveTimes.sealedAt = yield* Clock.currentTimeMillis;
          const tally = Result.isSuccess(sealed) ? sealed.success.tally : sealed.failure.tally;

          if (tally !== undefined && !toldTallies.has(tally)) {
            toldTallies.add(tally);
            liveTimes.tally = tally;
          }

          if (Result.isSuccess(sealed) && sealed.success.kind === LIVE_STATE.LIVE) {
            yield* Effect.forkScoped(Effect.andThen(firstMoved(sealed.success.state), rowsLanded));
          }

          return sealed;
        }),
      );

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

        if (!toldNotFound) yield* tell({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      });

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

        if (Option.isNone(opened)) {
          yield* standing;

          return;
        }

        let window = opened.value;
        let fromHeld = Option.isSome(recalled);

        const told = new Map<
          string,
          {
            readonly message: AgentTranscriptMessage;
            readonly at: number | undefined;
            readonly paged: boolean;
          }
        >();

        const heardPaged = (messages: readonly AgentTranscriptMessage[], cursor: string) => {
          const at = Number(cursorParts(cursor).revision);

          return messages.filter((message) => {
            const was = told.get(message.id);

            if (was !== undefined && !was.paged && was.at !== undefined && was.at > at)
              return false;
            told.set(message.id, { message, at, paged: true });

            return true;
          });
        };

        const heardDrawn = ({ messages, revision }: Drawn) =>
          messages.filter((message) => {
            const was = told.get(message.id);

            if (was?.message === message) return false;

            if (was !== undefined && canonical(was.message) === canonical(message)) {
              told.set(message.id, { ...was, message });

              return false;
            }

            const pagedLater =
              was?.paged === true &&
              was.at !== undefined &&
              revision !== undefined &&
              was.at >= revision;

            if (pagedLater) return false;
            told.set(message.id, { message, at: revision, paged: false });

            return true;
          });

        heardPaged(window.messages, window.cursor);

        const tellDrawn = (page: AgentTranscriptPage, state: TranscriptState) =>
          Effect.gen(function* () {
            if (state.kind !== LIVE_STATE.STANDING || "failure" in page) return;
            const drawn = heardDrawn(state.drawn);
            const past = pastHeld(drawn, state.drawn.messages, window.messages);
            const shown = new Set(held.rows()?.messages.map((message) => message.id));

            const fresh = drawn.filter(
              (message) => past.includes(message) || shown.has(message.id),
            );

            if (fresh.length === 0) return;
            const { seq, revision } = cursorParts(window.cursor);

            const cursor =
              state.drawn.lowest <= seq + 1 && state.drawn.highest > seq
                ? `${state.drawn.highest}:${revision}`
                : window.cursor;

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

        let live: SubscriptionRef.SubscriptionRef<TranscriptState> | undefined;

        const liveRead = Effect.gen(function* () {
          if (live !== undefined) return live;
          live = yield* standing;

          return live;
        });

        const firstRows = Effect.flatMap(liveRead, (stood) =>
          Effect.tap(firstMoved(stood), () => rowsLanded),
        );

        let wake: Effect.Effect<unknown> = Option.isSome(recalled) ? Effect.void : firstRows;

        let last: AgentTranscriptPage | undefined;
        let unansweredInRow = 0;

        const readAgain = () => {
          unansweredInRow += 1;

          return waitOrRegained(resealWait(unansweredInRow));
        };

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

          if (fromHeld && (unanswered(answer) || pageBehind(answer))) {
            yield* forgetCursor(held);
            const newest = yield* readNewest;

            if ("failure" in newest) {
              if (newest.failure === AGENT_CALL_FAILURE.NOT_FOUND) return;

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

          if (!("failure" in answer) && (answer.rewound ?? 0) !== (window.rewound ?? 0)) {
            fromHeld = false;
            const newest = yield* readNewest;

            if ("failure" in newest) {
              if (newest.failure === AGENT_CALL_FAILURE.NOT_FOUND) return;

              yield* liveRead;
              wake = readAgain();
              continue;
            }

            unansweredInRow = 0;
            window = newest;
            told.clear();
            heardPaged(newest.messages, newest.cursor);
            wake = Effect.void;
            continue;
          }

          fromHeld = false;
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

          if (answer.messages.length >= AGENT_BOUNDS.MESSAGES_PAGE) {
            wake = Effect.void;
            continue;
          }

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

      return yield* Effect.race(following, refusal);
    }),
  );
}
