import {
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_EVENTS_MAX_BYTES,
  type RunnerEnd,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { RUNNER_LOST_DETAIL, settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  readAgentOfConversation,
  readAgentRouting,
  recordAgentCompaction,
  recordAgentNativeSession,
  recordAgentStep,
  recordNativeHanded,
  takeAgentMentionedServers,
} from "@repo/database/models/agent-store";
import { markSessionBroken } from "@repo/database/models/claude-session-entries";
import {
  type NativeProjectionApplied,
  type NativeProjectionRow,
  withNativeProjection,
} from "@repo/database/models/native-projection-store";
import { setPlanStatus, setPlanUsage } from "@repo/database/models/provider-key-store";
import { acceptRunnerLine } from "@repo/database/models/runner-line-store";
import { progressTurns, queuedTurnOf, supersededTurnsOf } from "@repo/database/models/turn-state";
import {
  type ConversationTarget,
  type QueuedAgentTurn,
  QueuedTurnListener,
  type SettledAgentTurn,
  SettledTurnListener,
  type StartedAgentTurn,
  StartedTurnListener,
  type StoreWriter,
  storeWriter,
} from "@repo/database/models/writer";
import { CONVERSATION_RUNTIME, type ConversationRuntime } from "@repo/database/storage-vocabulary";
import { AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { SANDBOX_IDLE, SANDBOX_TOUCH_EVERY, type Sandbox } from "@repo/sandbox";
import { CARRY_ON_REASON, HTTP_METHOD, type UnparsedWireValue, WireValueSchema } from "@repo/wire";
import type { UsageLimitMove } from "@repo/wire/ui-messages";
import {
  Cause,
  Clock,
  Data,
  Duration,
  Effect,
  ErrorReporter,
  Layer,
  Option,
  Predicate,
  Result,
  Schema,
  type Scope,
} from "effect";
import {
  FetchHttpClient,
  HttpRouter,
  HttpServerRequest,
  type HttpServerResponse,
} from "effect/http";
import type * as HttpClient from "effect/http/HttpClient";
import { RUN_EVENT, type RunEvent, TURN_FAILURE, TURN_ORIGIN } from "../../core.js";
import type { GitHubApp } from "../../github/github-app.js";
import { afterResponse } from "../../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  HOSTED_REFUSAL_STATUS,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../../http/http-effect.js";
import { isDataException, logStoreFailure, storeFailureWords } from "../../http/store-failure.js";
import { providerModelOf } from "../../providers/model-catalog.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
import { reopenTaskForWork, settleTaskAfterTurn } from "../../tasks/task-finish.js";
import { turnAccountNames } from "../agent-runtime/servers.js";
import { agentSandboxName } from "../agent-sandbox-open.js";
import { roomAfterLimit, soonestResetBeside } from "../coder-host/agent-runtime-choice.js";
import { carriedOn } from "../coder-host/carry-on.js";
import { HARNESS_ADAPTERS, type NativeReader } from "../coder-host/harness-adapter.js";
import { RUNNER_ENDED, runnerEnded, runnerIdled } from "../coder-host/runner-sessions.js";
import { routedSessions } from "../coder-host/runtime-sessions.js";
import { turnRetried } from "../coder-host/steer.js";
import { CODER_TOOL_SET } from "../coder-host/tool-set.js";
import { TURN_PUBLISH, TurnQueue } from "../coder-host/turn-delivery.js";
import { compactNativeTurnHanded } from "../coder-host/turn-message.js";
import { touchAgentSandbox } from "../sandbox-use.js";
import { admitRunnerRequest, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import {
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import {
  heldProjection,
  NATIVE_WRITE,
  type NativeProjection,
  type NativeWrite,
  projectMoments,
  turnProgressed,
  withCallAccounts,
  withTurnAccounts,
  withTurnServers,
} from "./native-projection.js";
import { isApprovalEvent, landApprovalEvent } from "./runner-approvals.js";
import { redactKeepingPlanCodes, storableValue } from "./runner-moments.js";

/**
 * runner-events-app.ts -- where a native harness's runner posts its events, which land in the agent's transcript.
 *
 * The runner (`@repo/agent-runner`) posts every message its harness emits,
 * numbered in order, in batches, under the bearer it was launched with, and
 * posts a batch again until we take it. A bearer no standing coding
 * agent's conversation holds, a retired one's among them, is refused before
 * the body is read (`../workspace-mcp/bearer.ts`), as is a post naming a
 * launch other than the one its bearer was recorded as, read again under
 * the lock, so a runner a newer launch replaced applies nothing, even under
 * the bearer its sandbox's firewall now swaps in. The batch is read as moments
 * by the reader of the harness the conversation runs on
 * (`claude-code-moments.ts`, `codex-moments.ts`), folded into the store
 * writer's events
 * (`native-projection.ts`), and written under the conversation's lock in
 * one transaction with the number of the last event applied, so an event
 * already applied is passed over: a batch posted again, or two posts
 * racing, write nothing twice. A write the writer refuses is said in the
 * log and passed over, since the runner
 * posting the batch again would be refused again. So is an event the store
 * refuses as a data exception (a SQLSTATE of class 22, such as half a
 * character in a JSON value): the batch is landed again event by event, each
 * in its own transaction, the event the store cannot keep is passed over by
 * its number and reported by its number, type, and the store's code, never
 * its body, and those around it land, so one value the boundary's cleaning
 * did not foresee cannot hold back the transcript behind it. A failure a
 * later try may get past, a connection lost or a statement timed out, still
 * answers unavailable, which the runner posts again. The answer names the
 * last event applied or passed over, which a relaunch numbers its events after. A post while a
 * turn runs touches the runner's sandbox (`@repo/sandbox`'s `touch`), at
 * most every `SANDBOX_TOUCH_EVERY`, stamped in the projection under the same
 * lock, unless it ends the launch, whose runner uses the sandbox no more; a
 * warm runner with no turn touches nothing, so it cannot keep its own sandbox up.
 * A batch with no events is the runner's heartbeat (`@repo/agent-runner`'s
 * `RUNNER_HEARTBEAT`), posted every minute whatever its harness says, as it
 * may say nothing for an hour while a background command runs; it applies
 * nothing but that. The running turn's progress deadline
 * (`@repo/database/models/turn-state`), which the minute sweep fails it by
 * once it passes, is pushed on only by the turn's progress short of the
 * launch's end (`native-projection.ts`'s `turnProgressed`): any event, or a
 * heartbeat while the turn holds a call still unanswered or waits on
 * background work, so a runner alive with its harness stuck lapses too.
 *
 * Every turn the batch moves runs under the launch its bearer was recorded
 * as (`agent.runner_launch`), read under the lock: a turn the runner opens
 * is the one its line queued, where one stands queued, started under that
 * launch, and a turn still running under an older launch, whose runner this
 * one replaced, is failed as its runner lost before anything else is
 * applied, so its end, which is not coming, waits on no deadline.
 *
 * An ask a launch whose mode asks holds for a member, and its runner's word
 * of how one was settled, land beside the transcript in the same
 * transaction (`runner-approvals.ts`).
 *
 * The route also keeps what
 * the newest model call read on the agent's row for its context ring, the
 * batch's last such reading alone, and once a batch has started or ended a
 * turn, asks for the agent's title where none stands yet
 * (`../coder-host/title.ts`), which names its untitled task with it, once
 * the answer has left (`../../http/after-response.ts`), so the runner never
 * waits on the title model. A turn the batch failed is said in the log once
 * its row is written, by the ids it is found by and its redacted detail,
 * and reported as an issue unless the plan's limit failed it, which its user
 * expects.
 */

/** The path a runner posts its events to. */
export const RUNNER_EVENTS_PATH = "/api/agents/runner-events";

/** The most a batch may hold, which the runner splits its batches to stay within. */
const MAX_BODY_BYTES = RUNNER_EVENTS_MAX_BYTES;

/** The bytes a token stands for in a step's estimate. */
const BYTES_PER_TOKEN = 4;

const RunnerEventBatchSchema = Schema.Struct({
  events: Schema.Array(
    Schema.Struct({
      sequence: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
      message: WireValueSchema,
    }),
  ),
});

type RunnerEventBatch = typeof RunnerEventBatchSchema.Type;

const readBatch = Schema.decodeUnknownOption(RunnerEventBatchSchema);

/** A batch as the store can keep it: every NUL and half character its events carry replaced (`storableValue`). */
function storable(batch: RunnerEventBatch): RunnerEventBatch {
  return {
    events: batch.events.map(({ sequence, message }) => ({
      sequence,
      message: storableValue(message),
    })),
  };
}

/**
 * The tokens of a value's JSON as a step's estimate tells them: its bytes
 * over four, rounded up, the rule the retired runtime's steps were estimated by.
 */
function estimatedTokens(json: string): number {
  return Math.ceil(new TextEncoder().encode(json).byteLength / BYTES_PER_TOKEN);
}

/** The native harnesses whose runners post here. */
type PostingHarness = Exclude<ConversationRuntime, typeof CONVERSATION_RUNTIME.RETIRED>;

/** The harness a conversation's events are read as: its own, and Claude Code's for one on none, as a conversation from before runtimes read. */
function harnessReadAs(runtime: ConversationRuntime | undefined): PostingHarness {
  return runtime === undefined || runtime === CONVERSATION_RUNTIME.RETIRED
    ? CONVERSATION_RUNTIME.CLAUDE_CODE
    : runtime;
}

/** What the batch is applied for: the conversation, its agent, and what that agent runs on. */
interface Applying {
  readonly target: ConversationTarget;
  readonly agentId: string;
  readonly model: string;
  readonly reasoningEffort: string;
  readonly writer: StoreWriter;
  readonly read: NativeReader;
  /** Who pays for the agent, as recorded as it started; none for an agent from before payers. */
  readonly payer: AgentPayer | undefined;
  /** The subscription or API key its latest launch put it on, which the payer's word is written to; none where no launch recorded one, whose word no row takes. */
  readonly subscriptionId: string | undefined;
  /** The description or prompt the agent was handed first, whose share of its context the ring estimates. */
  readonly brief: string;
}

/** The kind of row each plan is kept in, the agent's subscription among them taking a turn's word on the plan; a key's payer has none. */
const PLAN_ROW: Partial<
  Record<AgentPayer, { readonly provider: ProviderKeyProvider; readonly kind: ProviderKeyKind }>
> = {
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION]: {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  },
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  },
  [AGENT_PAYER.GEMINI_SUBSCRIPTION]: {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
  },
};

/**
 * How long a Google AI plan's limit stands where Google named no reset, as
 * its 429 names none (`gemini-moments.ts`), before a launch tries the plan
 * again: a limit with no reset would otherwise stand until a turn found it
 * lifted, which none would where a key pays meanwhile, since every launch
 * passes a limited plan over. An hour, unmeasured on a real plan.
 */
const GEMINI_PLAN_LIMIT_RETRY = Duration.hours(1);

/** When a reached limit of a payer's plan resets where its harness named none: a Google AI plan's after its retry bound; none for any other, whose limits name their resets. */
function unnamedPlanReset(
  payer: AgentPayer | undefined,
  status: string,
  now: number,
): number | undefined {
  return payer === AGENT_PAYER.GEMINI_SUBSCRIPTION && status === PROVIDER_KEY_STATUS.LIMIT_REACHED
    ? now + Duration.toMillis(GEMINI_PLAN_LIMIT_RETRY)
    : undefined;
}

/** The API key row of the agent's model's provider, which pays for an agent on its starter's key. */
function apiKeyRowOf(
  model: string,
): { readonly provider: ProviderKeyProvider; readonly kind: ProviderKeyKind } | undefined {
  const provider = providerModelOf(model)?.provider;

  return provider === undefined ? undefined : { provider, kind: PROVIDER_KEY_KIND.API_KEY };
}

/** What one post applied: how many events, and the number of the last event the conversation has applied. */
interface Applied {
  readonly applied: number;
  readonly sequence: number | null;
}

/** A run whose sandbox a batch touches: the conversation, and the session its sandbox is named for. */
export interface RunnerAlive {
  readonly target: ConversationTarget;
  readonly sessionId: string | undefined;
}

/** A launch's end the batch applied: the conversation, the session it ran under, the number of its END event, why it ended where the END said, and the launch its post named, where it named one. */
export interface RunnerEnded {
  readonly target: ConversationTarget;
  readonly sessionId: string | undefined;
  readonly sequence: number;
  readonly reason?: RunnerEnd | undefined;
  readonly launch?: number | undefined;
}

/** What the route reads a batch with and tells of a launch's end. */
export interface RunnerEventsOptions<R = never> {
  /** How every conversation's messages are read; by the harness each conversation runs on where left out. */
  readonly read?: NativeReader;
  /**
   * Told once a batch that holds a launch's END has landed, after its
   * transaction: the sandbox's own lifecycle (P08's `runnerEnded`), which
   * stops nothing for a launch since replaced. Nothing where left out.
   */
  readonly ended?: (ended: RunnerEnded) => Effect.Effect<void, never, DatabaseServices | Sandbox>;
  /**
   * Told once a batch that holds a launch's IDLE, and no END after it, has
   * landed, after its transaction: the sandbox stopped where nothing holds
   * it, or the device's warm runner retired at once where its device waits
   * to update (`sandboxAtRunnerIdle`). Nothing where left out.
   */
  readonly idled?: (idled: RunnerEnded) => Effect.Effect<void, never, DatabaseServices | Sandbox>;
  /**
   * Told once a batch due a touch has landed, after its transaction: the
   * run's sandbox touched (`sandboxTouched`). Nothing where left out.
   */
  readonly alive?: (alive: RunnerAlive) => Effect.Effect<void, never, DatabaseServices | Sandbox>;
  /**
   * Told once a batch that started or ended a turn has landed, after its
   * transaction: the agent's title asked for where none stands
   * (`titleNativeAgent`). Nothing where left out.
   */
  readonly title?: (
    target: ConversationTarget,
    agent: Agent,
  ) => Effect.Effect<void, never, DatabaseServices | R>;
}

/**
 * A run's sandbox touched as a batch of its runner's events lands, and its
 * use recorded (`../sandbox-use.ts`'s `touchAgentSandbox`), which logs a
 * touch the sandbox did not confirm, since the next due batch, a minute on,
 * touches it again.
 */
export function sandboxTouched(
  alive: RunnerAlive,
): Effect.Effect<void, never, Sandbox | DatabaseServices> {
  const { sessionId } = alive;

  if (sessionId === undefined) return Effect.void;

  return touchAgentSandbox(agentSandboxName(sessionId));
}

/**
 * A launch's end as the sandbox hears it (`../coder-host/runner-sessions.ts`'s
 * `runnerEnded`), once the ended runner's last post has its answer, so that
 * post never waits on the runner lease: where a message the launch never
 * took waits, its queued turn is published again for a launch of its own
 * (`../coder-host/turn-delivery.ts`); otherwise its sandbox is stopped
 * where nothing holds it. A read that fails is said in the log and passed over, since the
 * events it ended are already kept.
 */
export function sandboxAtRunnerEnd(
  ended: RunnerEnded,
): Effect.Effect<void, never, DatabaseServices | Sandbox> {
  const { sessionId } = ended;

  if (sessionId === undefined) return Effect.void;

  return afterResponse(
    "a launch's end",
    runnerEnded({
      target: ended.target,
      sessionId,
      sequence: ended.sequence,
      reason: ended.reason,
      launch: ended.launch,
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.flatMap((left) =>
        left === RUNNER_ENDED.LINES_WAITING ? waitingRepublished(ended) : Effect.void,
      ),
      Effect.catch((failure) =>
        Effect.logWarning(`runner-events: a launch's end was not handed on: ${failure._tag}`),
      ),
    ),
  );
}

/**
 * The turn an ended launch's waiting lines await, where it stands queued,
 * published again for its delivery to launch a runner for them. Note that it
 * is published as an event of its own, not under the turn's id, because
 * Queues would drop it as the turn's first publish, whose delivery found the
 * ended runner up.
 */
const waitingRepublished = (ended: RunnerEnded) =>
  Effect.gen(function* () {
    const { userId, conversationId } = ended.target;
    const queued = yield* queuedTurnOf(conversationId);

    if (Option.isNone(queued)) return;
    const queue = yield* TurnQueue;
    yield* queue.publish({ userId, conversationId, turnId: queued.value }, TURN_PUBLISH.UNKEYED);
  });

/**
 * A launch's IDLE, once its post has its answer, so that post never waits
 * on the runner lease (`../coder-host/runner-sessions.ts`'s `runnerIdled`):
 * a sandbox stopped at once where nothing holds it, and a device's warm
 * runner retired at once where its device waits to switch release; a
 * device's runner otherwise stays warm, and ends itself past the window. A
 * stop or retire that fails is said in the log and passed over: a sandbox
 * still stops `SANDBOX_IDLE` after its last touch, and the host retires its
 * own warm runners while it waits to update.
 */
export function sandboxAtRunnerIdle(
  idled: RunnerEnded,
): Effect.Effect<void, never, DatabaseServices | Sandbox> {
  const { sessionId } = idled;

  if (sessionId === undefined) return Effect.void;

  return afterResponse(
    "a launch's idle",
    runnerIdled({ target: idled.target, sessionId, sequence: idled.sequence }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.asVoid,
      Effect.catch((failure) =>
        Effect.logWarning(`runner-events: the idle runner was not let go: ${failure._tag}`),
      ),
    ),
  );
}

/** Which of the batch's writes moved a turn: one started, one ended, or both, as the task follows them. */
interface TurnsMoved {
  readonly started: boolean;
  readonly ended: boolean;
}

/** Whether the writes start a turn, and whether they end one, by the events they carry. */
function turnsMovedBy(writes: readonly NativeWrite[]): TurnsMoved {
  const kinds = new Set(
    writes.flatMap((write) => (write.kind === NATIVE_WRITE.EVENT ? [write.event.kind] : [])),
  );

  return {
    started: kinds.has(RUN_EVENT.TURN_STARTED),
    ended: kinds.has(RUN_EVENT.TURN_ENDED),
  };
}

/** The numbers of the batch's unapplied events of one of the runner's own types. */
function runnerEventsOf(
  batch: RunnerEventBatch,
  after: number | null,
  type: (typeof RUNNER_EVENT)[keyof typeof RUNNER_EVENT],
): readonly number[] {
  return unapplied(batch, after).flatMap(({ sequence, message }) =>
    Predicate.isObject(message) && "type" in message && message.type === type ? [sequence] : [],
  );
}

const decodeEndReason = Schema.decodeUnknownOption(Schema.Literals(Object.values(RUNNER_END)));

/** The END events of the batch not yet applied, in order, each with why its launch ended, where it said a reason this build reads. */
function runnerEndsOf(
  batch: RunnerEventBatch,
  after: number | null,
): readonly { readonly sequence: number; readonly reason: RunnerEnd | undefined }[] {
  return unapplied(batch, after).flatMap(({ sequence, message }) =>
    Predicate.isObject(message) && "type" in message && message.type === RUNNER_EVENT.END
      ? [
          {
            sequence,
            reason: Option.getOrUndefined(
              decodeEndReason("reason" in message ? message.reason : undefined),
            ),
          },
        ]
      : [],
  );
}

const registered = (name: string): boolean => Object.hasOwn(CODER_TOOL_SET, name);

/** The events of the batch not yet applied, in order, each number once. */
function unapplied(batch: RunnerEventBatch, after: number | null): RunnerEventBatch["events"] {
  const seen = new Set<number>();

  return [...batch.events]
    .sort((left, right) => left.sequence - right.sequence)
    .filter((event) => {
      if ((after !== null && event.sequence <= after) || seen.has(event.sequence)) return false;
      seen.add(event.sequence);

      return true;
    });
}

/** A native turn that failed, as its issue names it: by its harness and failure kind, its ids and detail its attributes. */
class NativeTurnFailed extends Data.TaggedError("NativeTurnFailed")<{
  readonly message: string;
  readonly [ErrorReporter.attributes]: Readonly<Record<string, string>>;
}> {}

/** A failed turn of the batch, which it says once its row is written. */
type FailedTurn = Extract<NativeWrite, { kind: typeof NATIVE_WRITE.FAILED }>;

/** Whether the payer is the starter's own credential, or their machine's own login, whose refusal is theirs to mend rather than ours. */
function paysOwnCredential(payer: AgentPayer | undefined): boolean {
  return (
    payer === AGENT_PAYER.API_KEY ||
    payer === AGENT_PAYER.MAC_SIGN_IN ||
    (payer !== undefined && PLAN_ROW[payer] !== undefined)
  );
}

/**
 * Says a turn that failed in the log, and reports it as an issue unless its
 * user expected it: the plan's limit, or a refusal of their own key or plan,
 * such as a key expired. Note that the ids are the log's annotations, never
 * its words, so a line is found by them.
 */
function sayTurnFailed(
  failed: FailedTurn,
  harness: ConversationRuntime,
  payer: AgentPayer | undefined,
  ids: Readonly<Record<string, string>>,
) {
  const attributes = {
    ...ids,
    harness,
    turnId: failed.turnId,
    failure: failed.failure,
    detail: redactKeepingPlanCodes(failed.detail),
  };

  const issue = new NativeTurnFailed({
    message: `a ${harness} turn failed: ${failed.failure}`,
    [ErrorReporter.attributes]: attributes,
  });

  return Effect.andThen(
    Effect.logError("runner-events: a native turn failed").pipe(Effect.annotateLogs(attributes)),
    failed.expected || (failed.refused && paysOwnCredential(payer))
      ? Effect.void
      : ErrorReporter.report(Cause.fail(issue)),
  );
}

/** Says a write the writer refused, which is passed over rather than posted again. */
function reportRefused(what: string, result: Result.Result<unknown, { readonly refusal: string }>) {
  return Result.isFailure(result)
    ? Effect.logWarning(`runner-events: the store refused ${what}: ${result.failure.refusal}`)
    : Effect.void;
}

/** Lands the events gathered so far as one write of the writer. */
function landEvents(applying: Applying, events: readonly RunEvent[]) {
  return Effect.gen(function* () {
    if (events.length === 0) return;
    const results = yield* applying.writer.consumeAll(applying.target, events);

    for (const [index, result] of results.entries()) {
      yield* reportRefused(`a ${events[index]?.kind} event`, result);
    }
  });
}

/** One write the projection asked for, other than an event. */
function landWrite(
  applying: Applying,
  write: Exclude<NativeWrite, { kind: "event" }>,
  now: number,
) {
  const { target, writer } = applying;

  switch (write.kind) {
    case NATIVE_WRITE.ENQUEUE:
      return Effect.flatMap(
        writer.enqueueTurn(target, {
          turnId: write.turnId,
          // A native turn's id is the one a Stop names it by (`coder-host/stop.ts`), since no runtime mints another.
          runtimeTurnId: write.turnId,
          origin: TURN_ORIGIN.TYPED,
          model: applying.model,
          reasoningEffort: applying.reasoningEffort,
        }),
        (result) => reportRefused("a turn's queueing", result),
      );
    case NATIVE_WRITE.TAKE_LINE:
      // The runner's line is stamped taken, so no later launch is handed it again (`runner-lines-app.ts`),
      // and what its words handed the session is kept now that the session has them, in the batch's transaction.
      return Effect.flatMap(
        Effect.andThen(
          Effect.flatMap(
            acceptRunnerLine(target.userId, applying.agentId, write.clientId),
            (handed) =>
              Option.isSome(handed) ? recordNativeHanded(target, handed.value) : Effect.void,
          ),
          writer.takeAwaitingLine(target, {
            clientId: write.clientId,
            turnId: write.turnId,
            ...(write.snapshot === undefined
              ? undefined
              : {
                  snapshot: {
                    commit: write.snapshot.commit,
                    head: write.snapshot.head ?? null,
                    branch: write.snapshot.branch ?? null,
                  },
                }),
          }),
        ),
        (result) => reportRefused("a line's taking", result),
      );
    case NATIVE_WRITE.APPROVAL:
      return landApprovalEvent(target.conversationId, write.turnId, write.message, now);
    case NATIVE_WRITE.SESSION:
      return Effect.asVoid(
        recordAgentNativeSession(target.userId, applying.agentId, write.sessionId),
      );
    case NATIVE_WRITE.TRANSCRIPT_BROKEN:
      // A session whose stored transcript holds a gap is let go at the next launch, which replays the agent's steps.
      return markSessionBroken(target.userId, target.conversationId, write.sessionId);
    case NATIVE_WRITE.COMPACTED:
      // The summary may have dropped what the turns' messages handed, so the next message hands it again.
      return Effect.andThen(
        recordAgentCompaction(target.userId, applying.agentId, new Date(now)),
        compactNativeTurnHanded(target),
      );
    case NATIVE_WRITE.CONTEXT:
      // Note that the harness's own instructions and tools are no text we composed, so they are
      // told as the conversation's share rather than estimated, and the brief alone is estimated.
      return recordAgentStep(target.userId, applying.agentId, {
        ...write.usage,
        systemPromptTokens: 0,
        toolDefinitionTokens: 0,
        briefTokens: estimatedTokens(JSON.stringify(applying.brief)),
        at: now,
      });
    case NATIVE_WRITE.FAILED:
      // Said once the batch has landed, so a turn is said failed only once its row is.
      return Effect.void;
    case NATIVE_WRITE.CARRY_ON:
    case NATIVE_WRITE.RETRY:
      // Launched once the batch has landed, so the plan's limit is written before the next launch chooses its payer.
      return Effect.void;
    case NATIVE_WRITE.WAIT:
      // Note that the turn stays open past its progress deadline until the reset, when the minute sweep launches it.
      return Effect.asVoid(
        applying.writer.holdTurn(applying.target, {
          turnId: write.turnId,
          until: new Date(write.until),
        }),
      );
    case NATIVE_WRITE.PLAN_STATUS: {
      // Note that the row is the starter's credential that pays, the one the agent ran on: the plan's
      // subscription, or, for an agent its API key pays for, that key, which a refusal marks invalid and
      // a limit, its provider's quota or credit refusing it, marks out of quota. An agent no launch recorded
      // the credential of, one from before launches recorded it, writes to none, since a guess may mark another plan limited.
      const ownKey = applying.payer === AGENT_PAYER.API_KEY;
      const { subscriptionId } = applying;

      const row = ownKey
        ? apiKeyRowOf(applying.model)
        : applying.payer === undefined
          ? undefined
          : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;
      const resetsAt = write.resetsAt ?? unnamedPlanReset(applying.payer, write.status, now);

      return setPlanStatus(
        target.userId,
        row.provider,
        row.kind,
        ownKey && write.status === PROVIDER_KEY_STATUS.LIMIT_REACHED
          ? PROVIDER_KEY_STATUS.QUOTA_EXCEEDED
          : write.status,
        resetsAt === undefined ? undefined : new Date(resetsAt),
        new Date(write.turnOpenedAt ?? now),
        new Date(now),
        subscriptionId,
      );
    }

    case NATIVE_WRITE.PLAN_USAGE: {
      // Note that usage is a plan's alone, which no API key's row takes, and only the plan the agent's launch recorded.
      const { subscriptionId } = applying;
      const row = applying.payer === undefined ? undefined : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;

      return setPlanUsage(
        target.userId,
        row.provider,
        row.kind,
        {
          usedPercent: write.usedPercent,
          ...(write.windowMins !== undefined && { windowMins: write.windowMins }),
          ...(write.model !== undefined && { model: write.model }),
          ...(write.resetsAt !== undefined && { resetsAt: write.resetsAt }),
        },
        new Date(now),
        new Date(write.turnOpenedAt ?? now),
        subscriptionId,
      );
    }
  }
}

/**
 * The writes, in order: the events between two other writes land together
 * as one of the writer's batches, so a turn's journal is rewritten once per
 * run of them rather than once for each.
 */
function landWrites(applying: Applying, writes: readonly NativeWrite[], now: number) {
  return Effect.gen(function* () {
    let events: RunEvent[] = [];
    // Only the newest reading of the context stands, so one batch writes it once.
    const lastContext = writes.findLastIndex((write) => write.kind === NATIVE_WRITE.CONTEXT);

    for (const [index, write] of writes.entries()) {
      if (write.kind === NATIVE_WRITE.CONTEXT && index !== lastContext) continue;

      if (write.kind === NATIVE_WRITE.EVENT) {
        events.push(write.event);
        continue;
      }

      yield* landEvents(applying, events);
      events = [];
      yield* landWrite(applying, write, now);
    }

    yield* landEvents(applying, events);
  });
}

/**
 * The conversation's turns still running under a launch older than the one
 * posting, whose runner this launch replaced, failed as their runner lost,
 * or canceled where a Stop was asked of them; and the projection without the
 * turn it held, where that was one of them, so this launch opens its own.
 * The one turn the projection holds kept open on its plan's limit
 * (`retrying`) is carried onto this launch instead, which goes on with it.
 */
function supersededDropped(
  applying: Applying,
  state: NativeProjection,
  launch: number,
  now: number,
) {
  return Effect.gen(function* () {
    const { conversationId } = applying.target;
    const found = yield* supersededTurnsOf(conversationId, launch);

    if (found.length === 0) return state;
    // A turn its plan's limit cut short, kept open for the launch on the next payer, is this launch's to go on with.
    const retrying = state.turn?.retrying === true ? state.turn.id : undefined;

    if (retrying !== undefined && found.includes(retrying)) {
      yield* applying.writer.carryTurn(applying.target, { turnId: retrying, attempt: launch });
    }

    const superseded = found.filter((turnId) => turnId !== retrying);

    if (superseded.length === 0) return state;

    const failed = yield* settleRunnerLostTurns(
      applying.writer,
      conversationId,
      now,
      RUNNER_LOST_DETAIL,
      new Set(superseded),
      TURN_FAILURE.RUNNER_LOST,
    );

    if (failed.length > 0) {
      yield* Effect.logWarning("runner-events: a newer launch replaced a turn's runner").pipe(
        Effect.annotateLogs({ turnId: failed.join(","), failure: TURN_FAILURE.RUNNER_LOST }),
      );
    }

    const { turn, ...rest } = state;

    return turn !== undefined && superseded.includes(turn.id) ? rest : state;
  });
}

/** Whether an event's moments end the launch with its turn on the plan's limit, as the projection holds it or the moments say it. */
function endsOnLimit(state: NativeProjection, moments: readonly NativeMoment[]): boolean {
  if (!moments.some((moment) => moment.kind === NATIVE_MOMENT.ENDED)) return false;

  return (
    state.turn?.limited === true ||
    moments.some(
      (moment) => moment.kind === NATIVE_MOMENT.PLAN && moment.status === PLAN_STATUS.LIMIT_REACHED,
    )
  );
}

/** What a batch that ends a turn on the plan's limit reads once: the payers it moves between, or when it may wait until. */
interface AfterLimit {
  readonly moved?: UsageLimitMove | undefined;
  readonly resetsBeside?: number | undefined;
}

/**
 * Where a turn the plan's limit, or its key's quota, cut short may go on
 * with the next payer, the payers it moves between (`roomAfterLimit`), and
 * where none has room, when the soonest limit among the other subscriptions
 * resets (`soonestResetBeside`), which it may wait for: only for an agent
 * its plan or its API key pays for, past the subscription or key it ran on.
 */
function roomAfterLimitOf(applying: Applying) {
  return Effect.gen(function* () {
    const provider = providerModelOf(applying.model)?.provider;

    if (provider === undefined || applying.payer === undefined) return {};

    if (applying.payer !== AGENT_PAYER.API_KEY && PLAN_ROW[applying.payer] === undefined) {
      return {};
    }

    // Note that a Gemini launch on a key no row names ran on a Preview's stand-in, the one key a move would
    // offer again, so its turn ends with the limit's notice rather than relaunching on the key just refused.
    if (
      provider === MODEL_PROVIDER.GOOGLE &&
      applying.payer === AGENT_PAYER.API_KEY &&
      applying.subscriptionId === undefined
    ) {
      return {};
    }

    const { userId } = applying.target;
    const moved = yield* roomAfterLimit(userId, provider, applying.subscriptionId);

    if (moved !== undefined) return { moved } satisfies AfterLimit;

    return {
      resetsBeside: yield* soonestResetBeside(userId, provider, applying.subscriptionId),
    } satisfies AfterLimit;
  });
}

/** The batch's events not yet applied, projected and written, and the place the conversation keeps after them. */
function applyBatch(applying: Applying, batch: RunnerEventBatch, held: NativeProjectionRow) {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const events = unapplied(batch, held.sequence);
    const { conversationId } = applying.target;

    let state: NativeProjection = yield* supersededDropped(
      applying,
      heldProjection(held.projection),
      held.launch,
      now,
    );

    // A sandbox stops its idle window after its last touch, so a turn that ran all along, whether or not
    // this batch ends it, whose runner left it untouched past that window had it stop under the turn, and
    // the gap is said. Note that it is measured from the last touch, not the last post, because the touch
    // is what the stop counts from; one ending as the sandbox stopped tells that the runner went quiet.
    const untouched = state.keptAliveAt === undefined ? 0 : now - state.keptAliveAt;

    if (state.turn !== undefined && untouched > Duration.toMillis(SANDBOX_IDLE)) {
      yield* Effect.logWarning(
        `runner-events: a running turn's sandbox went ${Math.round(untouched / 1000)}s without a touch`,
      ).pipe(Effect.annotateLogs({ agentId: applying.agentId, conversationId }));
    }

    // The next turn the runner opens is the one its line queued, where one stands queued.
    let queuedTurnId = Option.getOrUndefined(yield* queuedTurnOf(conversationId));
    const { launch } = held;
    const writes: NativeWrite[] = [];
    const reports: string[] = [];
    // Whether another payer has room, or when a limit resets, read once and only for a batch that ends a turn on the plan's limit.
    let afterLimit: AfterLimit | undefined;
    // The owner's account names, read once for a batch that may open a turn, before its calls are written (`withCallAccounts`).
    let opening: Readonly<Record<string, string>> | undefined;

    for (const { sequence, message } of events) {
      const held: NativeHeld = {
        callName: (callId) => state.turn?.calls[callId],
        session: state.session,
        sequence,
        planLimited: state.rateLimit !== undefined,
      };

      // An event read with no turn under way may open one, so its calls are named by the names read for it.
      // Note that a read of the names that fails stamps none, so the turn's calls keep the names their ids give, and the turn goes on.
      if (state.turn === undefined && opening === undefined) {
        opening = yield* turnAccountNames(applying.target.userId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => ({})),
        );
      }

      const accounts = state.turn === undefined ? (opening ?? {}) : (state.turn.accounts ?? {});

      const moments = withCallAccounts(state, applying.read(message, held), accounts);

      if (afterLimit === undefined && endsOnLimit(state, moments)) {
        afterLimit = yield* roomAfterLimitOf(applying);
      }

      const projected = projectMoments(state, moments, {
        conversationId,
        sequence,
        now,
        attempt: launch,
        queuedTurnId,
        model: applying.model,
        ownKey: applying.payer === AGENT_PAYER.API_KEY,
        machineLogin: applying.payer === AGENT_PAYER.MAC_SIGN_IN,
        movedAfterLimit: afterLimit?.moved,
        resetsBeside: afterLimit?.resetsBeside,
        registered,
        report: (said) => reports.push(said),
      });

      state = projected.state;
      writes.push(...projected.writes);

      // An ask the runner holds lands under the turn that runs, after the writes that open that turn and before any that end it.
      if (isApprovalEvent(message)) {
        writes.push({ kind: NATIVE_WRITE.APPROVAL, turnId: state.turn?.id, message });
      }

      // A turn starting takes the servers mentioned to the agent since its last turn started
      // (`agent-runtime/servers.ts`), and keeps them for its calls at our own
      // MCP server, which hands them whatever the switches say (`integrations/connection-door.ts`).
      // They are taken event by event, so a turn that starts and ends within one batch takes its
      // own, never the next turn's.
      for (const write of projected.writes) {
        if (write.kind !== NATIVE_WRITE.ENQUEUE) continue;

        if (write.turnId === queuedTurnId) queuedTurnId = undefined;

        const taken = yield* takeAgentMentionedServers(
          applying.target.userId,
          applying.target.conversationId,
        );

        state = withTurnServers(state, write.turnId, taken);
        state = withTurnAccounts(state, write.turnId, opening ?? {});
      }
    }

    // Each is said under the agent's ids, so what a harness said that no turn keeps is found by them.
    for (const said of reports) {
      yield* Effect.logWarning(`runner-events: ${said}`).pipe(
        Effect.annotateLogs({ agentId: applying.agentId, conversationId }),
      );
    }

    yield* landWrites(applying, writes, now);
    const last = events.at(-1)?.sequence;
    const ends = runnerEndsOf(batch, held.sequence);

    // Only the turn's progress pushes on its deadline (`turn-state.ts`), a heartbeat only where the turn
    // is expected to be silent, so a runner gone quiet, or alive with its harness stuck, lapses.
    if (ends.length === 0 && turnProgressed(events.length, state)) {
      yield* progressTurns(conversationId, launch, now);
    }

    // Only the batch's last IDLE is told, and none where the launch ended in the same batch.
    const idle =
      ends.length === 0
        ? runnerEventsOf(batch, held.sequence, RUNNER_EVENT.IDLE).at(-1)
        : undefined;

    // Any post while a turn runs is its sandbox in use, a heartbeat with no events among them, but a
    // warm runner with no turn keeps nothing up, a batch that ends the launch touches nothing, since
    // its runner uses the sandbox no more, and a launch that has applied nothing yet has a sandbox
    // that opened moments ago.
    const sequence = last ?? held.sequence;

    const keepsAlive =
      sequence !== null &&
      ends.length === 0 &&
      state.turn !== undefined &&
      (state.keptAliveAt === undefined ||
        now - state.keptAliveAt >= Duration.toMillis(SANDBOX_TOUCH_EVERY));

    if (keepsAlive) state = { ...state, keptAliveAt: now };

    const result = {
      applied: { applied: events.length, sequence: last ?? held.sequence } satisfies Applied,
      ends,
      idle,
      turns: turnsMovedBy(writes),
      failed: writes.filter((write): write is FailedTurn => write.kind === NATIVE_WRITE.FAILED),
      retried: writes.flatMap((write) => (write.kind === NATIVE_WRITE.RETRY ? [write] : [])),
      carriedOn: writes.flatMap((write) =>
        write.kind === NATIVE_WRITE.CARRY_ON
          ? [{ turnId: write.turnId, lostSequence: write.lostSequence }]
          : [],
      ),
      keepsAlive,
    };

    return sequence === null || (last === undefined && !keepsAlive)
      ? { result }
      : { result, saved: { sequence, projection: state } };
  });
}

/** What applying a batch answers once its transaction commits. */
type BatchResult = Effect.Success<ReturnType<typeof applyBatch>>["result"];

/** What a batch landed, and the turns its transaction started, settled, and queued, heard once it commits. */
interface Landed {
  readonly result: BatchResult;
  readonly started: readonly StartedAgentTurn[];
  readonly settled: readonly SettledAgentTurn[];
  readonly queued: readonly QueuedAgentTurn[];
}

/** A runner's message's `type` as a log line may carry it: one identifier, never a value. */
const MESSAGE_TYPE_PATTERN = /^[A-Za-z_]{1,64}$/;

/** What a passed over event's type reads where it has none of that shape. */
const UNKNOWN_MESSAGE_TYPE = "unknown";

/** An event the store refused to keep, as its issue names it: its ids, number, type and the store's code its attributes. */
class UnkeptRunnerEvent extends Data.TaggedError("UnkeptRunnerEvent")<{
  readonly message: string;
  readonly [ErrorReporter.attributes]: Readonly<Record<string, string>>;
}> {}

/** A batch's answer that lands nothing past the number given. */
function landedNothing(sequence: number | null): BatchResult {
  return {
    applied: { applied: 0, sequence },
    ends: [],
    idle: undefined,
    turns: { started: false, ended: false },
    failed: [],
    retried: [],
    carriedOn: [],
    keepsAlive: false,
  };
}

/**
 * `apply` run over the conversation's projection in one transaction, with
 * the turns its writer heard it move. Note that each try hears into its
 * own lists, so a try rolled back tells nobody of a turn it moved.
 */
function landInOne<R>(
  applying: Applying,
  bearerDigest: string,
  launch: number | undefined,
  apply: (
    held: NativeProjectionRow,
  ) => Effect.Effect<NativeProjectionApplied<BatchResult>, StoreFailure, R>,
) {
  return Effect.gen(function* () {
    const started: StartedAgentTurn[] = [];
    const settled: SettledAgentTurn[] = [];
    const queued: QueuedAgentTurn[] = [];

    const hearing = Layer.mergeAll(
      Layer.succeed(StartedTurnListener, {
        heard: (turn) => Effect.sync(() => void started.push(turn)),
      }),
      Layer.succeed(SettledTurnListener, {
        heard: (turn) => Effect.sync(() => void settled.push(turn)),
      }),
      Layer.succeed(QueuedTurnListener, {
        heard: (turn) => Effect.sync(() => void queued.push(turn)),
      }),
    );

    const applied = yield* withNativeProjection(applying.target, bearerDigest, apply, launch).pipe(
      Effect.provide(hearing),
    );

    return Option.map(applied, (result): Landed => ({ result, started, settled, queued }));
  });
}

/** Two landings of one post's events, one after the other, as the one landing they tell of. */
function joined(before: Landed, after: Landed): Landed {
  const ends = [...before.result.ends, ...after.result.ends];

  return {
    result: {
      applied: {
        applied: before.result.applied.applied + after.result.applied.applied,
        sequence: after.result.applied.sequence,
      },
      ends,
      // Only the last IDLE is told, and none where the launch ended in the same post.
      idle: ends.length === 0 ? (after.result.idle ?? before.result.idle) : undefined,
      turns: {
        started: before.result.turns.started || after.result.turns.started,
        ended: before.result.turns.ended || after.result.turns.ended,
      },
      failed: [...before.result.failed, ...after.result.failed],
      retried: [...before.result.retried, ...after.result.retried],
      carriedOn: [...before.result.carriedOn, ...after.result.carriedOn],
      keepsAlive: before.result.keepsAlive || after.result.keepsAlive,
    },
    started: [...before.started, ...after.started],
    settled: [...before.settled, ...after.settled],
    queued: [...before.queued, ...after.queued],
  };
}

/**
 * Says an event passed over in the log, and reports it as an issue, by its
 * ids, number, type, and the store's failure in kinds and code alone, never
 * the event's body, which may quote a tool's output.
 */
function sayPassedOver(
  applying: Applying,
  event: RunnerEventBatch["events"][number],
  failure: StoreFailure,
) {
  const { message } = event;
  const type = Predicate.isObject(message) && "type" in message ? message.type : undefined;

  const attributes = {
    agentId: applying.agentId,
    conversationId: applying.target.conversationId,
    sequence: String(event.sequence),
    type: Predicate.isString(type) && MESSAGE_TYPE_PATTERN.test(type) ? type : UNKNOWN_MESSAGE_TYPE,
    failure: storeFailureWords(failure),
  };

  return Effect.andThen(
    Effect.logError("runner-events: an event the store cannot keep was passed over").pipe(
      Effect.annotateLogs(attributes),
    ),
    ErrorReporter.report(
      Cause.fail(
        new UnkeptRunnerEvent({
          message: "a runner's event the store cannot keep was passed over",
          [ErrorReporter.attributes]: attributes,
        }),
      ),
    ),
  );
}

/**
 * An event the store refused as a data exception, passed over: the
 * conversation's place moved past it, its projection as it stood, so a
 * batch posted again passes over it too, and said once it is. Nothing is
 * said for an event another post applied first.
 */
function passOver(
  applying: Applying,
  bearerDigest: string,
  launch: number | undefined,
  event: RunnerEventBatch["events"][number],
  failure: StoreFailure,
) {
  return Effect.gen(function* () {
    let moved = false;

    const passed = yield* landInOne(applying, bearerDigest, launch, (held) =>
      Effect.sync(() => {
        if (held.sequence !== null && event.sequence <= held.sequence) {
          return { result: landedNothing(held.sequence) };
        }

        moved = true;

        return {
          result: landedNothing(event.sequence),
          saved: { sequence: event.sequence, projection: heldProjection(held.projection) },
        };
      }),
    );

    if (moved) yield* sayPassedOver(applying, event, failure);

    return passed;
  });
}

/**
 * The batch's events landed one by one, each in its own transaction, an
 * event the store refuses as a data exception passed over, so those around
 * it land; nothing where the conversation was cleared or its bearer retired
 * along the way.
 */
function landEventByEvent(
  applying: Applying,
  batch: RunnerEventBatch,
  bearerDigest: string,
  launch: number | undefined,
) {
  return Effect.gen(function* () {
    let landed: Landed | undefined;

    for (const event of unapplied(batch, null)) {
      const each = yield* landInOne(applying, bearerDigest, launch, (held) =>
        applyBatch(applying, { events: [event] }, held),
      ).pipe(
        Effect.catchIf(isDataException, (failure) =>
          passOver(applying, bearerDigest, launch, event, failure),
        ),
      );

      if (Option.isNone(each)) return Option.none<Landed>();
      landed = landed === undefined ? each.value : joined(landed, each.value);
    }

    return Option.fromNullishOr(landed);
  });
}

/**
 * The batch landed in one transaction, or, where the store refused it as a
 * data exception, which it would refuse again however often the runner
 * posted it, event by event (`landEventByEvent`), so one event it cannot
 * keep is passed over rather than holding back every event behind it. A
 * failure a later try may get past, such as a connection lost, fails the
 * post, which the runner posts again.
 */
function landBatch(
  applying: Applying,
  batch: RunnerEventBatch,
  bearerDigest: string,
  launch: number | undefined,
) {
  return landInOne(applying, bearerDigest, launch, (held) =>
    applyBatch(applying, batch, held),
  ).pipe(
    Effect.catchIf(
      (failure) => batch.events.length > 0 && isDataException(failure),
      () => landEventByEvent(applying, batch, bearerDigest, launch),
    ),
  );
}

/** How many events a batch that would not decode says it holds, where it holds an array of them. */
function eventCountOf(parsed: UnparsedWireValue): number | undefined {
  if (!Predicate.isObject(parsed) || !("events" in parsed)) return undefined;

  return Array.isArray(parsed.events) ? parsed.events.length : undefined;
}

/**
 * A runner's batch refused for good, logged by its status, size, and event
 * count, never its body. Note that it is logged here because the runner
 * ends on such a refusal (`packages/agent-runner/src/events.ts`), and its turn's
 * lease then runs out, whose settle can say only that the runner went.
 */
const batchRefused = (
  ids: { readonly agentId: string; readonly conversationId: string },
  refusal: HostedRefusal,
  size: { readonly bytes: number | string; readonly events?: number | undefined },
) =>
  Effect.logWarning(`runner-events: a batch was refused: ${refusal.error}`).pipe(
    Effect.annotateLogs({
      ...ids,
      status: HOSTED_REFUSAL_STATUS[refusal.error],
      bytes: size.bytes,
      events: size.events ?? "unknown",
    }),
  );

/** POST: one batch of a runner's events, admitted by its bearer and applied once. */
const runnerEventsEndpoint = /* @__PURE__ */ Effect.fn("web/runnerEventsEndpoint")(function* <R>(
  options: RunnerEventsOptions<R>,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  | HttpServerRequest.HttpServerRequest
  | DatabaseServices
  | Scope.Scope
  | Sandbox
  | GitHubApp
  | HttpClient.HttpClient
  | R
> {
  const { read, ended, idled, alive, title } = options;
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const { bearer, runner } = yield* admitRunnerRequest(request);
  const { target } = runner;
  // Every line the batch writes, and every issue it raises, names the account the agent runs for.
  yield* Effect.annotateLogsScoped({ userId: target.userId });

  const agent = yield* hostedStoreOrUnavailable(
    readAgentOfConversation(target.userId, target.conversationId),
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(target.userId, agent.value.id));
  const harness = harnessReadAs(Option.getOrUndefined(Option.map(routing, (row) => row.runtime)));
  const reader = read ?? HARNESS_ADAPTERS[harness].reader;
  const refusedFor = { agentId: agent.value.id, conversationId: target.conversationId };

  const body = yield* readBodyBytesEffect(MAX_BODY_BYTES).pipe(
    Effect.tapError((refusal) =>
      batchRefused(refusedFor, refusal, {
        bytes: request.headers.get("content-length") ?? `over ${MAX_BODY_BYTES}`,
      }),
    ),
  );

  const parsed = yield* parseJsonBytes(body).pipe(
    Effect.tapError((refusal) => batchRefused(refusedFor, refusal, { bytes: body.byteLength })),
  );

  const batch = readBatch(parsed);

  if (Option.isNone(batch)) {
    yield* batchRefused(refusedFor, HOSTED_REFUSAL.INVALID_REQUEST, {
      bytes: body.byteLength,
      events: eventCountOf(parsed),
    });

    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

  const applying: Applying = {
    target,
    agentId: agent.value.id,
    model: agent.value.model,
    reasoningEffort: agent.value.effort,
    writer,
    read: reader,
    payer: Option.getOrUndefined(routing)?.payer ?? undefined,
    subscriptionId: Option.getOrUndefined(routing)?.subscriptionId ?? undefined,
    brief: agent.value.prompt ?? agent.value.descriptionSnapshot ?? "",
  };

  const landed = yield* hostedStoreOrUnavailable(
    landBatch(applying, storable(batch.value), runnerTokenDigest(bearer), runner.launch),
  );

  // Note that a conversation cleared, or a bearer retired, since the bearer was read takes nothing more.
  if (Option.isNone(landed)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const { started, settled, queued, result: applied } = landed.value;

  // Note that the turns the batch settles are heard once its transaction commits, not as the
  // writer's savepoint inside it ends, so what a listener reads of a turn (its final words, for
  // the Slack thread and the agent's starter) is what the batch wrote, and a rolled back batch
  // tells nobody.
  const starting = yield* Effect.serviceOption(StartedTurnListener);

  if (Option.isSome(starting)) {
    yield* Effect.forEach(started, starting.value.heard, { discard: true });
  }

  const listener = yield* Effect.serviceOption(SettledTurnListener);

  if (Option.isSome(listener)) {
    yield* Effect.forEach(settled, listener.value.heard, { discard: true });
  }

  // The turns the batch queued for a runner, as a turn that ended well queues one for the lines it never took, are handed on once it commits too.
  const queuing = yield* Effect.serviceOption(QueuedTurnListener);

  if (Option.isSome(queuing)) {
    yield* Effect.forEach(queued, queuing.value.heard, { discard: true });
  }

  // Note that an agent on no task has none to name, take up, or settle.
  const { taskId } = agent.value;
  const { runtimeSessionId } = runner;

  for (const failed of applied.failed) {
    yield* sayTurnFailed(failed, harness, applying.payer, {
      agentId: agent.value.id,
      conversationId: target.conversationId,
      ...(taskId === null ? undefined : { taskId }),
      ...(runtimeSessionId === undefined ? undefined : { sandboxSessionId: runtimeSessionId }),
    });
  }

  // A turn kept open on its plan's limit goes on in a launch on the next payer, once the limit is written;
  // one whose session the harness could not resume, in a fresh session handed the agent's steps.
  for (const { turnId, replay } of applied.retried) {
    const what = replay === true ? "a turn whose session was lost" : "a limited turn";
    yield* afterResponse(
      `${what}'s retry`,
      turnRetried({ ...target, turnId }, replay === true).pipe(
        Effect.flatMap((went) =>
          went ? Effect.void : Effect.logWarning(`runner-events: ${what} was not retried`),
        ),
        Effect.catch((failure) =>
          Effect.logWarning(`runner-events: ${what} was not retried: ${failure._tag}`),
        ),
        Effect.annotateLogs({
          agentId: agent.value.id,
          conversationId: target.conversationId,
          turnId,
        }),
      ),
    );
  }

  // A turn whose runner waited for the model's provider goes on by a carry-on line, once the wait's end is written.
  for (const { turnId, lostSequence } of applied.carriedOn) {
    yield* afterResponse(
      "a reconnected turn's carry-on",
      carriedOn(
        routedSessions,
        agent.value,
        turnId,
        CARRY_ON_REASON.CONNECTION_LOST,
        lostSequence,
      ).pipe(
        Effect.annotateLogs({
          agentId: agent.value.id,
          conversationId: target.conversationId,
          turnId,
        }),
      ),
    );
  }

  // The task follows the turns the batch moved, once their rows are written: a turn starting takes
  // it up, and a turn's end archives the agent with a task moved to Done while it worked
  // (`tasks/task-finish.ts`).
  if (applied.turns.started && taskId !== null) {
    yield* reopenTaskForWork(target.userId, taskId);
  }

  if (applied.turns.ended && taskId !== null) {
    yield* settleTaskAfterTurn(target.userId, taskId, agent.value.id);
  }

  // Note that the title runs after the answer, kept awake past it, because the runner need not wait on a model.
  if (title !== undefined && (applied.turns.started || applied.turns.ended)) {
    yield* afterResponse("a coding agent's title", title(target, agent.value));
  }

  if (alive !== undefined && applied.keepsAlive) {
    yield* alive({ target, sessionId: runner.runtimeSessionId });
  }

  if (ended !== undefined) {
    for (const { sequence, reason } of applied.ends) {
      yield* ended({
        target,
        sessionId: runner.runtimeSessionId,
        sequence,
        reason,
        launch: runner.launch,
      });
    }
  }

  if (idled !== undefined && applied.idle !== undefined) {
    yield* idled({
      target,
      sessionId: runner.runtimeSessionId,
      sequence: applied.idle,
    });
  }

  return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, applied.applied);
});

/** The group: the one events path, read as the conversation's harness's unless told otherwise, and the hosted vocabulary's own refusal for any other. Note that a carry-on line is a message to the agent (`carriedOn`), which reaches what any message does. */
export function runnerEventsApp<R = never>(
  options: RunnerEventsOptions<R> = {},
): WebRoutes<DatabaseServices | Sandbox | GitHubApp | HttpClient.HttpClient | R> {
  const endpoint = runnerEventsEndpoint(options);

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, RUNNER_EVENTS_PATH, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
