import {
  RUNNER_END,
  RUNNER_EVENT,
  RUNNER_EVENTS_MAX_BYTES,
  type RunnerEnd,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb, type ScopedDatabase } from "@repo/database/core/scoped-db";
import {
  RUNNER_LOST_DETAIL,
  RUNNER_REPLACED_DETAIL,
  settleRunnerLostTurns,
} from "@repo/database/models/abandoned-turns";
import { agentPlaceOf } from "@repo/database/models/agent-place";
import {
  type Agent,
  type AgentWithoutText,
  keepAgentLiveStep,
  readAgentBriefSizeOfConversation,
  readAgentOfConversation,
  readAgentRouting,
  recordAgentCompaction,
  recordAgentFallback,
  recordAgentLiveStep,
  recordAgentNativeSession,
  recordAgentStep,
  takeAgentMentionedServers,
} from "@repo/database/models/agent-store";
import { markSessionBroken } from "@repo/database/models/claude-session-segments";
import {
  type NativeProjectionApplied,
  type NativeProjectionRow,
  withNativeProjection,
} from "@repo/database/models/native-projection-store";
import {
  listProviderKeyRows,
  listWorkspaceProviderKeyRows,
  setPlanOfferedModels,
  setPlanStatus,
  setPlanUsage,
  setPlanUsageWindows,
} from "@repo/database/models/provider-key-store";
import { acceptRunnerLine } from "@repo/database/models/runner-line-store";
import { progressTurns, queuedTurnOf, supersededTurns } from "@repo/database/models/turn-state";
import {
  type ConversationTarget,
  type PausedAgentTurn,
  PausedTurnListener,
  type QueuedAgentTurn,
  QueuedTurnListener,
  type SettledAgentTurn,
  SettledTurnListener,
  type StartedAgentTurn,
  StartedTurnListener,
  type StoreWriter,
  storeWriter,
} from "@repo/database/models/writer";
import type { StoredAgentStep } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME, type ConversationRuntime } from "@repo/database/storage-vocabulary";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_PAYER,
  type AgentCredentialSource,
  type AgentKind,
  type AgentMachineKind,
  type AgentPayer,
} from "@repo/features/agent-wire";
import { DEFAULT_HARNESS } from "@repo/features/harness-spec";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { SANDBOX_TOUCH_EVERY, type SandboxRegistry } from "@repo/sandbox";
import {
  CARRY_ON_REASON,
  HTTP_METHOD,
  isRecord,
  isWireArray,
  RUNNER_PROTOCOL,
  type RunnerHandshake,
  RunnerHandshakeSchema,
  type RunnerProtocolRefusal,
  type SandboxProviderKey,
  type UnparsedWireValue,
  WireValueSchema,
} from "@repo/wire";
import { canonicalCallsOf } from "@repo/wire/ui-messages";
import {
  Cause,
  Clock,
  Data,
  Duration,
  Effect,
  ErrorReporter,
  Layer,
  Metric,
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
import { apiKeyLookupOf } from "../../accounts/own-api-key.js";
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
import { reopenTaskForWork } from "../../tasks/task-finish.js";
import { turnAccountNames } from "../agent-runtime/servers.js";
import { withPlacedRecordedSandbox } from "../agent-sandbox-open.js";
import {
  type AfterLimit,
  fallbackAfterExclusion,
  keyReachOf,
  machineRoomAfterLimit,
  onFallbackModel,
  roomAfterLimit,
  soonestResetBeside,
} from "../coder-host/agent-runtime-choice.js";
import { carriedOn } from "../coder-host/carry-on.js";
import {
  HARNESS_ADAPTERS,
  type HarnessReading,
  type NativeReader,
} from "../coder-host/harness-adapter.js";
import { estimatedTokens } from "../coder-host/prefix-tokens.js";
import { RUNNER_ENDED, runnerEnded, runnerIdled } from "../coder-host/runner-sessions.js";
import { routedSessions } from "../coder-host/runtime-sessions.js";
import { turnRetryLogged } from "../coder-host/steer.js";
import { CODER_TOOL_SET } from "../coder-host/tool-set.js";
import { queuedTurnRepublished } from "../coder-host/turn-delivery.js";
import {
  compactNativeTurnHanded,
  landNativeTurnHandedValue,
  readNativeTurnHanded,
} from "../coder-host/turn-message.js";
import { runsInSandbox, type SandboxedAgent } from "../machine/in-sandbox.js";
import { RUNNING_TURN_LEASE_TTL, touchRunningTurnSandbox } from "../sandbox-use.js";
import { admitRunnerRequest, runnerTokenDigest } from "../workspace-mcp/bearer.js";
import {
  heardFromModel,
  limitResetAt,
  NATIVE_MOMENT,
  type NativeHeld,
  type NativeMoment,
  PLAN_STATUS,
} from "./native-moments.js";
import {
  heldProjection,
  limitResetOrder,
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

export const RUNNER_EVENTS_PATH = "/api/agents/runner-events";

const MAX_BODY_BYTES = RUNNER_EVENTS_MAX_BYTES;

const RUNNER_ATTACHES = Metric.counter("app.runner.attaches", {
  description: "Launches whose first events landed, by whether their runner sent a handshake",
  incremental: true,
});

const HANDSHAKE_SENT = { YES: "sent", NO: "missing" } as const;

const countAttach = (handshake: RunnerHandshake | undefined) =>
  Metric.update(
    Metric.withAttributes(RUNNER_ATTACHES, {
      handshake: handshake === undefined ? HANDSHAKE_SENT.NO : HANDSHAKE_SENT.YES,
    }),
    1,
  );

function protocolRefusal(protocol: number, agent: SandboxedAgent): string {
  const fix = runsInSandbox(agent)
    ? "Rebuild the sandbox image"
    : `Update ${PRODUCT_NAME} on this agent's device`;

  return `This agent's runner speaks protocol ${protocol}, and ${PRODUCT_NAME} speaks protocol ${RUNNER_PROTOCOL}. ${fix}, then send a message to try again.`;
}

const RunnerEventBatchSchema = Schema.Struct({
  handshake: Schema.optionalKey(RunnerHandshakeSchema),
  events: Schema.Array(
    Schema.Struct({
      sequence: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
      message: WireValueSchema,
    }),
  ),
});

type RunnerEventBatch = typeof RunnerEventBatchSchema.Type;

const readBatch = Schema.decodeUnknownOption(RunnerEventBatchSchema);

function storable(batch: RunnerEventBatch): RunnerEventBatch {
  return {
    events: batch.events.map(({ sequence, message }) => ({
      sequence,
      message: storableValue(message),
    })),
  };
}

type PostingHarness = Exclude<ConversationRuntime, typeof CONVERSATION_RUNTIME.RETIRED>;

function harnessReadAs(runtime: ConversationRuntime | undefined): PostingHarness {
  return runtime === undefined || runtime === CONVERSATION_RUNTIME.RETIRED
    ? DEFAULT_HARNESS
    : runtime;
}

interface Posting {
  readonly target: ConversationTarget;
  readonly db: ScopedDatabase;
  readonly agentId: string;
  readonly workspaceId: string;
  readonly model: string;
  readonly chosenModel: string;
  readonly harness: PostingHarness;
  readonly reasoningEffort: string;
  readonly writer: StoreWriter;
  readonly read: NativeReader;
  readonly idleNotice: HarnessReading["idleNotice"];
  readonly briefJsonBytes: number;
  readonly machine: AgentMachineKind | undefined;
  readonly sandboxProvider: SandboxProviderKey | null | undefined;
  readonly deviceId: string | null | undefined;
  readonly kind?: AgentKind | undefined;
  readonly credentialSource?: AgentCredentialSource | undefined;
}

interface Applying extends Posting {
  readonly payer: AgentPayer | undefined;
  readonly subscriptionId: string | undefined;
  readonly launchedAt: number | undefined;
}

function credentialSavedBy(
  launchedAt: number | undefined,
  turnOpenedAt: number | undefined,
  now: number,
): Date {
  const at = turnOpenedAt ?? now;

  return new Date(launchedAt === undefined ? at : Math.min(launchedAt, at));
}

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

const GEMINI_PLAN_LIMIT_RETRY = Duration.minutes(10);

function unnamedPlanReset(
  payer: AgentPayer | undefined,
  status: string,
  now: number,
): number | undefined {
  return payer === AGENT_PAYER.GEMINI_SUBSCRIPTION && status === PROVIDER_KEY_STATUS.LIMIT_REACHED
    ? now + Duration.toMillis(GEMINI_PLAN_LIMIT_RETRY)
    : undefined;
}

function apiKeyRowOf(
  model: string,
): { readonly provider: ProviderKeyProvider; readonly kind: ProviderKeyKind } | undefined {
  const provider = providerModelOf(model)?.provider;

  return provider === undefined ? undefined : { provider, kind: PROVIDER_KEY_KIND.API_KEY };
}

interface Applied {
  readonly applied: number;
  readonly sequence: number | null;
}

export interface RunnerAlive {
  readonly target: ConversationTarget;
  readonly sessionId: string | undefined;
}

export interface RunnerEnded {
  readonly target: ConversationTarget;
  readonly sessionId: string | undefined;
  readonly sequence: number;
  readonly reason?: RunnerEnd | undefined;
  readonly launch: number;
}

export interface RunnerEventsOptions<R = never> {
  readonly read?: NativeReader;
  readonly ended?: (
    ended: RunnerEnded,
  ) => Effect.Effect<void, never, DatabaseServices | SandboxRegistry>;
  readonly idled?: (
    idled: RunnerEnded,
  ) => Effect.Effect<void, never, DatabaseServices | SandboxRegistry>;
  readonly alive?: (
    alive: RunnerAlive,
  ) => Effect.Effect<void, never, DatabaseServices | SandboxRegistry>;
  readonly title?: (
    target: ConversationTarget,
    agent: AgentWithoutText,
  ) => Effect.Effect<void, never, DatabaseServices | R>;
  readonly turnStarted?: (
    agent: AgentWithoutText,
  ) => Effect.Effect<void, never, DatabaseServices | SandboxRegistry | HttpClient.HttpClient | R>;
}

export function sandboxTouched(
  alive: RunnerAlive,
): Effect.Effect<void, never, SandboxRegistry | DatabaseServices> {
  const { sessionId } = alive;

  if (sessionId === undefined) return Effect.void;

  return Effect.asVoid(
    withPlacedRecordedSandbox(sessionId, (sandboxName) =>
      touchRunningTurnSandbox(sandboxName, alive.target),
    ),
  );
}

export function sandboxAtRunnerEnd(
  ended: RunnerEnded,
): Effect.Effect<void, never, DatabaseServices | SandboxRegistry> {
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
        left === RUNNER_ENDED.LINES_WAITING ? queuedTurnRepublished(ended.target) : Effect.void,
      ),
      Effect.catch((failure) =>
        Effect.logWarning(`runner-events: a launch's end was not handed on: ${failure._tag}`),
      ),
    ),
  );
}

export function sandboxAtRunnerIdle(
  idled: RunnerEnded,
): Effect.Effect<void, never, DatabaseServices | SandboxRegistry> {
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

interface TurnsMoved {
  readonly started: boolean;
  readonly ended: boolean;
}

function turnsMovedBy(writes: readonly NativeWrite[]): TurnsMoved {
  const kinds = new Set(
    writes.flatMap((write) => (write.kind === NATIVE_WRITE.EVENT ? [write.event.kind] : [])),
  );

  return {
    started: kinds.has(RUN_EVENT.TURN_STARTED),
    ended:
      kinds.has(RUN_EVENT.TURN_ENDED) ||
      writes.some((write) => write.kind === NATIVE_WRITE.FAILED && write.unopened === true),
  };
}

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

class NativeTurnFailed extends Data.TaggedError("NativeTurnFailed")<{
  readonly message: string;
  readonly [ErrorReporter.attributes]: Readonly<Record<string, string>>;
}> {}

type FailedTurn = Extract<NativeWrite, { kind: typeof NATIVE_WRITE.FAILED }>;

function paysOwnCredential(payer: AgentPayer | undefined): boolean {
  return (
    payer === AGENT_PAYER.API_KEY ||
    payer === AGENT_PAYER.MAC_SIGN_IN ||
    (payer !== undefined && PLAN_ROW[payer] !== undefined)
  );
}

const paidThroughCustomEndpoint = (
  { target, workspaceId }: Posting,
  payer: AgentPayer | undefined,
  subscriptionId: string | undefined,
) =>
  payer !== AGENT_PAYER.API_KEY || subscriptionId === undefined
    ? Effect.succeed(false)
    : Effect.map(
        Effect.all([
          listProviderKeyRows(target.userId, workspaceId, PROVIDER_KEY_KIND.API_KEY),
          listWorkspaceProviderKeyRows(workspaceId),
        ]),
        (rows) => rows.flat().some((row) => row.id === subscriptionId && row.baseUrl !== null),
      ).pipe(Effect.orElseSucceed(() => false));

function sayTurnFailed(
  failed: FailedTurn,
  harness: ConversationRuntime,
  payer: AgentPayer | undefined,
  failedAtCustomEndpoint: boolean,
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
    failed.expected || failedAtCustomEndpoint || (failed.refused && paysOwnCredential(payer))
      ? Effect.void
      : ErrorReporter.report(Cause.fail(issue)),
  );
}

function reportRefused(what: string, result: Result.Result<unknown, { readonly refusal: string }>) {
  return Result.isFailure(result)
    ? Effect.logWarning(`runner-events: the store refused ${what}: ${result.failure.refusal}`)
    : Effect.void;
}

function landEvents(applying: Applying, events: readonly RunEvent[]) {
  return Effect.gen(function* () {
    if (events.length === 0) return;
    const results = yield* applying.writer.consumeAll(applying.target, events);

    for (const [index, result] of results.entries()) {
      yield* reportRefused(`a ${events[index]?.kind} event`, result);
    }
  });
}

type ContextWrite = Extract<NativeWrite, { kind: typeof NATIVE_WRITE.CONTEXT }>;

const measuredStep = (applying: Applying, { usage }: ContextWrite, now: number) =>
  Effect.map(
    readNativeTurnHanded(applying.target),
    ({ prefixTokens }): StoredAgentStep => ({
      ...usage,
      systemPromptTokens: prefixTokens?.systemPrompt ?? 0,
      toolDefinitionTokens: prefixTokens?.toolDefinitions ?? 0,
      briefTokens: estimatedTokens(applying.briefJsonBytes),
      at: now,
    }),
  );

function landWrite(
  applying: Applying,
  write: Exclude<NativeWrite, { kind: "event" } | ContextWrite>,
  now: number,
) {
  const { target, writer } = applying;

  switch (write.kind) {
    case NATIVE_WRITE.ENQUEUE:
      return Effect.flatMap(
        writer.enqueueTurn(target, {
          turnId: write.turnId,
          runtimeTurnId: write.turnId,
          origin: TURN_ORIGIN.TYPED,
          model: applying.model,
          reasoningEffort: applying.reasoningEffort,
        }),
        (result) => reportRefused("a turn's queueing", result),
      );
    case NATIVE_WRITE.TAKE_LINE:
      return Effect.flatMap(
        Effect.andThen(
          Effect.flatMap(
            acceptRunnerLine(target.userId, applying.agentId, write.clientId),
            (handed) =>
              Option.isSome(handed) ? landNativeTurnHandedValue(target, handed.value) : Effect.void,
          ),
          writer.takeAwaitingLine(target, {
            clientId: write.clientId,
            turnId: write.turnId,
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
      return markSessionBroken(target, write.sessionId);
    case NATIVE_WRITE.COMPACTED:
      return Effect.andThen(
        recordAgentCompaction(target.userId, applying.agentId, new Date(now)),
        compactNativeTurnHanded(target),
      );
    case NATIVE_WRITE.FAILED:
      return write.unopened === true
        ? Effect.asVoid(
            settleRunnerLostTurns(
              writer,
              target.conversationId,
              now,
              TURN_FAILURE.RUNNER_LOST,
              write.detail.length > 0 ? write.detail : RUNNER_LOST_DETAIL,
              new Set([write.turnId]),
            ),
          )
        : Effect.void;
    case NATIVE_WRITE.CARRY_ON:
      return Effect.void;
    case NATIVE_WRITE.RETRY: {
      const { fallbackModel } = write;

      return fallbackModel === undefined
        ? Effect.void
        : Effect.flatMap(memberDb(target.userId), (db) =>
            recordAgentFallback({
              db,
              agentId: applying.agentId,
              model: applying.chosenModel,
              fallbackModel,
            }),
          );
    }

    case NATIVE_WRITE.WAIT:
      return Effect.asVoid(
        applying.writer.holdTurn(applying.target, {
          turnId: write.turnId,
          until: new Date(write.until),
        }),
      );
    case NATIVE_WRITE.PLAN_STATUS: {
      const ownKey = applying.payer === AGENT_PAYER.API_KEY;

      if (ownKey && write.status === PROVIDER_KEY_STATUS.INVALID) return Effect.void;

      const { subscriptionId } = applying;

      const row = ownKey
        ? apiKeyRowOf(applying.model)
        : applying.payer === undefined
          ? undefined
          : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;
      const resetsAt = write.resetsAt ?? unnamedPlanReset(applying.payer, write.status, now);

      const resets = row.provider === PROVIDER_KEY_PROVIDER.GOOGLE && resetsAt !== undefined;

      return setPlanStatus({
        userId: target.userId,
        workspaceId: applying.workspaceId,
        provider: row.provider,
        kind: row.kind,
        status:
          ownKey && write.status === PROVIDER_KEY_STATUS.LIMIT_REACHED && !resets
            ? PROVIDER_KEY_STATUS.QUOTA_EXCEEDED
            : write.status,
        limitResetsAt: resetsAt === undefined ? undefined : new Date(resetsAt),
        savedBy: credentialSavedBy(applying.launchedAt, write.turnOpenedAt, now),
        statusBy: new Date(write.turnOpenedAt ?? now),
        now: new Date(now),
        subscriptionId,
      });
    }

    case NATIVE_WRITE.PLAN_USAGE: {
      const { subscriptionId } = applying;
      const row = applying.payer === undefined ? undefined : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;

      return setPlanUsage({
        userId: target.userId,
        provider: row.provider,
        kind: row.kind,
        window: {
          usedPercent: write.usedPercent,
          ...(write.windowMins !== undefined && { windowMins: write.windowMins }),
          ...(write.model !== undefined && { model: write.model }),
          ...(write.resetsAt !== undefined && { resetsAt: write.resetsAt }),
        },
        heardAt: new Date(now),
        savedBy: credentialSavedBy(applying.launchedAt, write.turnOpenedAt, now),
        subscriptionId,
      });
    }

    case NATIVE_WRITE.PLAN_USAGE_READ: {
      const { subscriptionId } = applying;
      const row = applying.payer === undefined ? undefined : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;

      return setPlanUsageWindows(
        target.userId,
        subscriptionId,
        write.windows,
        new Date(now),
        null,
        credentialSavedBy(applying.launchedAt, undefined, now),
      );
    }

    case NATIVE_WRITE.PLAN_MODELS_READ: {
      const { subscriptionId } = applying;
      const row = applying.payer === undefined ? undefined : PLAN_ROW[applying.payer];

      if (row === undefined || subscriptionId === undefined) return Effect.void;

      return setPlanOfferedModels({
        userId: target.userId,
        provider: row.provider,
        kind: row.kind,
        models: write.models,
        savedBy: credentialSavedBy(applying.launchedAt, undefined, now),
        subscriptionId,
      });
    }
  }
}

function landWrites(applying: Applying, writes: readonly NativeWrite[], now: number) {
  return Effect.gen(function* () {
    let events: RunEvent[] = [];
    let step: StoredAgentStep | undefined;
    const lastContext = writes.findLastIndex((write) => write.kind === NATIVE_WRITE.CONTEXT);

    for (const [index, write] of writes.entries()) {
      if (write.kind === NATIVE_WRITE.CONTEXT && index !== lastContext) continue;

      if (write.kind === NATIVE_WRITE.EVENT) {
        events.push(write.event);
        continue;
      }

      yield* landEvents(applying, events);
      events = [];

      if (write.kind === NATIVE_WRITE.CONTEXT) step = yield* measuredStep(applying, write, now);
      else yield* landWrite(applying, write, now);
    }

    yield* landEvents(applying, events);

    return step;
  });
}

function supersededDropped(
  applying: Applying,
  state: NativeProjection,
  launch: number,
  now: number,
) {
  return Effect.gen(function* () {
    const { conversationId } = applying.target;
    const found = yield* supersededTurns(applying.db, launch);

    if (found.length === 0) return state;
    const retrying = state.turn?.retrying === true ? state.turn.id : undefined;

    if (retrying !== undefined && found.includes(retrying)) {
      yield* applying.writer.carryTurn(applying.target, {
        turnId: retrying,
        attempt: launch,
        model: applying.model,
        reasoningEffort: applying.reasoningEffort,
      });
    }

    const superseded = found.filter((turnId) => turnId !== retrying);

    if (superseded.length === 0) return state;

    const failed = yield* settleRunnerLostTurns(
      applying.writer,
      conversationId,
      now,
      TURN_FAILURE.RUNNER_LOST,
      RUNNER_REPLACED_DETAIL,
      new Set(superseded),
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

function endsOnLimit(state: NativeProjection, moments: readonly NativeMoment[]): boolean {
  if (!moments.some((moment) => moment.kind === NATIVE_MOMENT.ENDED)) return false;

  return (
    state.turn?.limited === true ||
    moments.some(
      (moment) => moment.kind === NATIVE_MOMENT.PLAN && moment.status === PLAN_STATUS.LIMIT_REACHED,
    )
  );
}

function endsOnExcludedModel(state: NativeProjection, moments: readonly NativeMoment[]): boolean {
  if (!moments.some((moment) => moment.kind === NATIVE_MOMENT.ENDED)) return false;

  return (
    state.turn?.planExcludesModel === true ||
    moments.some(
      (moment) =>
        (moment.kind === NATIVE_MOMENT.ENDED || moment.kind === NATIVE_MOMENT.RESULT) &&
        moment.planExcludesModel === true,
    )
  );
}

function limitResetOf(
  state: NativeProjection,
  moments: readonly NativeMoment[],
  now: number,
): number | undefined {
  let named = state.rateLimitResetsAt;
  let quota = state.quotaResetsAt;
  let documented: number | undefined;

  for (const moment of moments) {
    if (moment.kind === NATIVE_MOMENT.RATE_LIMIT && moment.refused) {
      named = moment.resetsAt ?? named;
    } else if (moment.kind === NATIVE_MOMENT.QUOTA_RESET && moment.resetsAt > now) {
      quota = moment.resetsAt;
    } else if (moment.kind === NATIVE_MOMENT.PLAN && moment.keyResets !== undefined) {
      documented = limitResetAt(moment.keyResets, now);
    }
  }

  return limitResetOrder({ named, quota, documented });
}

function roomAfterLimitOf(applying: Applying, loginResetsAt: number | undefined) {
  return Effect.gen(function* () {
    const provider = providerModelOf(applying.model)?.provider;

    if (provider === undefined || applying.payer === undefined) return {};

    const lookup = apiKeyLookupOf({
      kind: applying.kind,
      credentialSource: applying.credentialSource ?? AGENT_CREDENTIAL_SOURCE.OWNER,
    });

    if (!runsInSandbox(applying)) {
      const { payer, subscriptionId } = applying;
      const cutShort = { payer, subscriptionId };

      return yield* machineRoomAfterLimit(
        applying.target.userId,
        applying.workspaceId,
        agentPlaceOf(applying),
        provider,
        cutShort,
        loginResetsAt,
        lookup,
      );
    }

    if (applying.payer !== AGENT_PAYER.API_KEY && PLAN_ROW[applying.payer] === undefined) {
      return {};
    }

    if (
      provider === MODEL_PROVIDER.GOOGLE &&
      applying.payer === AGENT_PAYER.API_KEY &&
      applying.subscriptionId === undefined
    ) {
      return {};
    }

    const { userId } = applying.target;
    const { workspaceId } = applying;

    const moved = yield* roomAfterLimit(
      userId,
      workspaceId,
      provider,
      yield* keyReachOf(userId, applying),
      applying.subscriptionId,
      lookup,
      applying.model,
    );

    if (moved !== undefined) return { moved } satisfies AfterLimit;

    return {
      resetsBeside: yield* soonestResetBeside(
        userId,
        workspaceId,
        provider,
        applying.subscriptionId,
        lookup,
        applying.model,
      ),
    } satisfies AfterLimit;
  });
}

function fallbackOf(applying: Applying, listed: readonly string[] | undefined) {
  if (applying.model !== applying.chosenModel) return Effect.succeed(null);

  return fallbackAfterExclusion(
    {
      userId: applying.target.userId,
      organizationId: applying.workspaceId,
      model: applying.model,
      kind: applying.kind,
      credentialSource: applying.credentialSource,
      machine: applying.machine,
      deviceId: applying.deviceId,
      sandboxProvider: applying.sandboxProvider,
    },
    listed,
  );
}

function applyBatch(applying: Applying, batch: RunnerEventBatch, held: NativeProjectionRow) {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const events = unapplied(batch, held.sequence);
    const { conversationId } = applying.target;

    let state: NativeProjection = yield* supersededDropped(
      applying,
      yield* heldProjection(held.projection),
      held.launch,
      now,
    );

    const untouched = state.keptAliveAt === undefined ? 0 : now - state.keptAliveAt;

    if (state.turn !== undefined && untouched > Duration.toMillis(RUNNING_TURN_LEASE_TTL)) {
      yield* Effect.logWarning(
        `runner-events: a running turn's sandbox went ${Math.round(untouched / 1000)}s without a touch`,
      ).pipe(Effect.annotateLogs({ agentId: applying.agentId, conversationId }));
    }

    let queuedTurnId = Option.getOrUndefined(yield* queuedTurnOf(conversationId));
    const { launch } = held;
    const writes: NativeWrite[] = [];
    const reports: string[] = [];
    let afterLimit: AfterLimit | undefined;
    let planModels: readonly string[] | undefined;
    let fallbackModel: string | undefined;
    let opening: Readonly<Record<string, string>> | undefined;
    let heard = false;
    let worked = false;
    const idleNotices = new Set<string>();

    for (const { sequence, message } of events) {
      const held: NativeHeld = {
        callName: (callId) => state.turn?.calls[callId],
        session: state.session,
        sequence,
        planLimited: state.rateLimit !== undefined,
      };

      if (state.turn === undefined && opening === undefined) {
        opening = yield* turnAccountNames(applying.target).pipe(
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => ({})),
        );
      }

      const accounts = state.turn === undefined ? (opening ?? {}) : (state.turn.accounts ?? {});

      const moments = withCallAccounts(state, applying.read(message, held), accounts);
      heard ||= heardFromModel(moments);
      const idleNotice = applying.idleNotice?.(message);

      if (idleNotice === undefined) worked = true;
      else idleNotices.add(idleNotice);

      if (afterLimit === undefined && endsOnLimit(state, moments)) {
        afterLimit = yield* roomAfterLimitOf(applying, limitResetOf(state, moments, now));
      }

      for (const moment of moments) {
        if (moment.kind === NATIVE_MOMENT.PLAN_MODELS_READ) planModels = moment.models;
      }

      if (fallbackModel === undefined && endsOnExcludedModel(state, moments)) {
        fallbackModel = (yield* fallbackOf(applying, planModels)) ?? undefined;
      }

      const projected = projectMoments(state, moments, {
        conversationId,
        sequence,
        now,
        attempt: launch,
        queuedTurnId,
        model: applying.model,
        harness: applying.harness,
        payer: applying.payer,
        ownKey: applying.payer === AGENT_PAYER.API_KEY,
        machineLogin: applying.payer === AGENT_PAYER.MAC_SIGN_IN,
        movedAfterLimit: afterLimit?.moved,
        resetsBeside: afterLimit?.resetsBeside,
        fallbackModel,
        canonicalCalls: canonicalCallsOf(message),
        registered,
        report: (said) => reports.push(said),
      });

      state = projected.state;
      writes.push(...projected.writes);

      if (isApprovalEvent(message)) {
        writes.push({ kind: NATIVE_WRITE.APPROVAL, turnId: state.turn?.id, message });
      }

      for (const write of projected.writes) {
        if (write.kind === NATIVE_WRITE.FAILED && write.turnId === queuedTurnId) {
          queuedTurnId = undefined;
        }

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

    for (const said of reports) {
      yield* Effect.logWarning(`runner-events: ${said}`).pipe(
        Effect.annotateLogs({ agentId: applying.agentId, conversationId }),
      );
    }

    const step = yield* landWrites(applying, writes, now);
    const last = events.at(-1)?.sequence;
    const attached = last !== undefined && state.attachedLaunch !== launch;

    if (attached) state = { ...state, attachedLaunch: launch };

    const ends = runnerEndsOf(batch, held.sequence);

    const progressed = turnProgressed(worked, state);

    if (ends.length === 0 && progressed) {
      yield* progressTurns(conversationId, launch, now, heard);
    }

    if (!progressed && state.turn !== undefined && idleNotices.size > 0) {
      yield* Effect.logInfo(
        `runner-events: notices that renew no lease: ${[...idleNotices].join(", ")}`,
      ).pipe(
        Effect.annotateLogs({ agentId: applying.agentId, conversationId, turnId: state.turn.id }),
      );
    }

    const idle =
      ends.length === 0
        ? runnerEventsOf(batch, held.sequence, RUNNER_EVENT.IDLE).at(-1)
        : undefined;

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
      step,
      turns: turnsMovedBy(writes),
      failed: writes.filter((write): write is FailedTurn => write.kind === NATIVE_WRITE.FAILED),
      retried: writes.flatMap((write) => (write.kind === NATIVE_WRITE.RETRY ? [write] : [])),
      carriedOn: writes.flatMap((write) =>
        write.kind === NATIVE_WRITE.CARRY_ON
          ? [{ turnId: write.turnId, lostSequence: write.lostSequence }]
          : [],
      ),
      keepsAlive,
      attached,
    };

    return sequence === null || (last === undefined && !keepsAlive)
      ? { result }
      : { result, saved: { sequence, projection: state } };
  });
}

type BatchResult = Effect.Success<ReturnType<typeof applyBatch>>["result"];

interface Landed {
  readonly result: BatchResult;
  readonly payer: AgentPayer | undefined;
  readonly subscriptionId: string | undefined;
  readonly started: readonly StartedAgentTurn[];
  readonly settled: readonly SettledAgentTurn[];
  readonly queued: readonly QueuedAgentTurn[];
  readonly paused: readonly PausedAgentTurn[];
}

const MESSAGE_TYPE_PATTERN = /^[A-Za-z_]{1,64}$/;

const UNKNOWN_MESSAGE_TYPE = "unknown";

class UnkeptRunnerEvent extends Data.TaggedError("UnkeptRunnerEvent")<{
  readonly message: string;
  readonly [ErrorReporter.attributes]: Readonly<Record<string, string>>;
}> {}

function landedNothing(sequence: number | null): BatchResult {
  return {
    applied: { applied: 0, sequence },
    ends: [],
    idle: undefined,
    step: undefined,
    turns: { started: false, ended: false },
    failed: [],
    retried: [],
    carriedOn: [],
    keepsAlive: false,
    attached: false,
  };
}

function landInOne<R>(
  posting: Posting,
  bearerDigest: string,
  launch: number,
  apply: (
    applying: Applying,
    held: NativeProjectionRow,
  ) => Effect.Effect<NativeProjectionApplied<BatchResult>, StoreFailure, R>,
) {
  return Effect.gen(function* () {
    const started: StartedAgentTurn[] = [];
    const settled: SettledAgentTurn[] = [];
    const queued: QueuedAgentTurn[] = [];
    const paused: PausedAgentTurn[] = [];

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
      Layer.succeed(PausedTurnListener, {
        heard: (turn) => Effect.sync(() => void paused.push(turn)),
      }),
    );

    const applied = yield* withNativeProjection(
      posting.target,
      bearerDigest,
      (held) => {
        const payer = held.payer ?? undefined;
        const subscriptionId = held.subscriptionId ?? undefined;
        const launchedAt = held.launchedAt?.getTime();

        return Effect.map(
          apply({ ...posting, payer, subscriptionId, launchedAt }, held),
          (landed) => ({
            ...landed,
            result: { result: landed.result, payer, subscriptionId },
          }),
        );
      },
      launch,
    ).pipe(Effect.provide(hearing));

    return Option.map(
      applied,
      (landed): Landed => ({ ...landed, started, settled, queued, paused }),
    );
  });
}

function joined(before: Landed, after: Landed): Landed {
  const ends = [...before.result.ends, ...after.result.ends];

  return {
    payer: after.payer,
    subscriptionId: after.subscriptionId,
    result: {
      applied: {
        applied: before.result.applied.applied + after.result.applied.applied,
        sequence: after.result.applied.sequence,
      },
      ends,
      idle: ends.length === 0 ? (after.result.idle ?? before.result.idle) : undefined,
      step: after.result.step ?? before.result.step,
      turns: {
        started: before.result.turns.started || after.result.turns.started,
        ended: before.result.turns.ended || after.result.turns.ended,
      },
      failed: [...before.result.failed, ...after.result.failed],
      retried: [...before.result.retried, ...after.result.retried],
      carriedOn: [...before.result.carriedOn, ...after.result.carriedOn],
      keepsAlive: before.result.keepsAlive || after.result.keepsAlive,
      attached: before.result.attached || after.result.attached,
    },
    started: [...before.started, ...after.started],
    settled: [...before.settled, ...after.settled],
    queued: [...before.queued, ...after.queued],
    paused: [...before.paused, ...after.paused],
  };
}

function sayPassedOver(
  posting: Posting,
  event: RunnerEventBatch["events"][number],
  failure: StoreFailure,
) {
  const { message } = event;
  const type = Predicate.isObject(message) && "type" in message ? message.type : undefined;

  const attributes = {
    agentId: posting.agentId,
    conversationId: posting.target.conversationId,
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

function passOver(
  posting: Posting,
  bearerDigest: string,
  launch: number,
  event: RunnerEventBatch["events"][number],
  failure: StoreFailure,
) {
  return Effect.gen(function* () {
    let moved = false;

    const passed = yield* landInOne(posting, bearerDigest, launch, (_applying, held) =>
      Effect.gen(function* () {
        if (held.sequence !== null && event.sequence <= held.sequence) {
          return { result: landedNothing(held.sequence) };
        }

        const projection = yield* heldProjection(held.projection);
        moved = true;

        return {
          result: landedNothing(event.sequence),
          saved: { sequence: event.sequence, projection },
        };
      }),
    );

    if (moved) yield* sayPassedOver(posting, event, failure);

    return passed;
  });
}

function landStep(
  { target, db, agentId }: Posting,
  { step, turns }: BatchResult,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  if (step === undefined) return turns.ended ? keepAgentLiveStep(db, agentId) : Effect.void;

  return turns.ended
    ? recordAgentStep(target.userId, agentId, step)
    : recordAgentLiveStep({ id: agentId, userId: target.userId }, step);
}

function landEventByEvent(
  posting: Posting,
  batch: RunnerEventBatch,
  bearerDigest: string,
  launch: number,
) {
  return Effect.gen(function* () {
    let landed: Landed | undefined;

    for (const event of unapplied(batch, null)) {
      const each = yield* landInOne(posting, bearerDigest, launch, (applying, held) =>
        applyBatch(applying, { events: [event] }, held),
      ).pipe(
        Effect.catchIf(isDataException, (failure) =>
          passOver(posting, bearerDigest, launch, event, failure),
        ),
      );

      if (Option.isNone(each)) return Option.none<Landed>();
      landed = landed === undefined ? each.value : joined(landed, each.value);
    }

    return Option.fromNullishOr(landed);
  });
}

function landBatch(
  posting: Posting,
  batch: RunnerEventBatch,
  bearerDigest: string,
  launch: number,
) {
  return landInOne(posting, bearerDigest, launch, (applying, held) =>
    applyBatch(applying, batch, held),
  ).pipe(
    Effect.catchIf(
      (failure) => batch.events.length > 0 && isDataException(failure),
      () => landEventByEvent(posting, batch, bearerDigest, launch),
    ),
  );
}

function eventCountOf(parsed: UnparsedWireValue): number | undefined {
  if (!isRecord(parsed)) return undefined;

  return isWireArray(parsed.events) ? parsed.events.length : undefined;
}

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

const runnerEventsEndpoint = /* @__PURE__ */ Effect.fn("web/runnerEventsEndpoint")(function* <R>(
  options: RunnerEventsOptions<R>,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  | HttpServerRequest.HttpServerRequest
  | DatabaseServices
  | Scope.Scope
  | SandboxRegistry
  | GitHubApp
  | HttpClient.HttpClient
  | R
> {
  const { read, ended, idled, alive, title, turnStarted } = options;
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const { bearer, runner, db } = yield* admitRunnerRequest(request);
  const { target } = runner;
  yield* Effect.annotateLogsScoped({ userId: target.userId });

  const agent = yield* hostedStoreOrUnavailable(
    readAgentBriefSizeOfConversation(db, target.conversationId),
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(target.userId, agent.value.id));
  const harness = harnessReadAs(Option.getOrUndefined(Option.map(routing, (row) => row.runtime)));
  const reading: HarnessReading = HARNESS_ADAPTERS[harness];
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

  const { handshake, events } = batch.value;

  if (handshake !== undefined && events.length === 0) {
    yield* Effect.annotateCurrentSpan({
      runnerProtocol: handshake.protocol,
      harnessVersion: handshake.harnessVersion,
    });

    if (handshake.protocol !== RUNNER_PROTOCOL) {
      const refusal: RunnerProtocolRefusal = {
        protocolRefused: protocolRefusal(handshake.protocol, agent.value),
      };

      yield* Effect.logWarning(
        `runner-events: a runner was refused: it speaks protocol ${handshake.protocol}`,
      ).pipe(Effect.annotateLogs(refusedFor));

      return hostedJsonResponse(HOSTED_HTTP_STATUS.UPGRADE_REQUIRED, refusal);
    }
  }

  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

  const running = onFallbackModel(agent.value);

  const posting: Posting = {
    target,
    db,
    agentId: agent.value.id,
    workspaceId: agent.value.organizationId,
    model: running.model,
    chosenModel: agent.value.model,
    harness,
    reasoningEffort: running.effort,
    writer,
    read: read ?? reading.reader,
    idleNotice: reading.idleNotice,
    briefJsonBytes: agent.value.briefJsonBytes,
    machine: agent.value.machine,
    sandboxProvider: agent.value.sandboxProvider,
    deviceId: agent.value.deviceId,
    kind: agent.value.kind,
    credentialSource: agent.value.credentialSource,
  };

  const restored = runnerEventsOf(batch.value, null, RUNNER_EVENT.CONNECTION_RESTORED).length > 0;

  const carrying = restored
    ? yield* hostedStoreOrUnavailable(readAgentOfConversation(target.userId, target.conversationId))
    : Option.none<Agent>();

  if (restored && Option.isNone(carrying)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

  const landed = yield* hostedStoreOrUnavailable(
    landBatch(posting, storable(batch.value), runnerTokenDigest(bearer), runner.launch),
  );

  if (Option.isNone(landed)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
  const { started, settled, queued, paused, payer, subscriptionId, result: applied } = landed.value;

  yield* landStep(posting, applied).pipe(Effect.catch(logStoreFailure));

  if (applied.attached) yield* countAttach(handshake);

  const starting = yield* Effect.serviceOption(StartedTurnListener);

  if (Option.isSome(starting)) {
    yield* Effect.forEach(started, starting.value.heard, { discard: true });
  }

  if (started.length > 0 && turnStarted !== undefined) yield* turnStarted(agent.value);

  const { taskId } = agent.value;

  if (applied.turns.started && taskId !== null) {
    yield* reopenTaskForWork(target.userId, taskId);
  }

  const listener = yield* Effect.serviceOption(SettledTurnListener);

  if (Option.isSome(listener)) {
    yield* Effect.forEach(settled, listener.value.heard, { discard: true });
  }

  const pausing = yield* Effect.serviceOption(PausedTurnListener);

  if (Option.isSome(pausing)) {
    yield* Effect.forEach(paused, pausing.value.heard, { discard: true });
  }

  const queuing = yield* Effect.serviceOption(QueuedTurnListener);

  if (Option.isSome(queuing)) {
    yield* Effect.forEach(queued, queuing.value.heard, { discard: true });
  }

  const { runtimeSessionId } = runner;

  for (const failed of applied.failed) {
    const failedAtCustomEndpoint =
      failed.providerAnswered === true &&
      (yield* paidThroughCustomEndpoint(posting, payer, subscriptionId));

    yield* sayTurnFailed(failed, harness, payer, failedAtCustomEndpoint, {
      agentId: agent.value.id,
      conversationId: target.conversationId,
      ...(taskId === null ? undefined : { taskId }),
      ...(runtimeSessionId === undefined ? undefined : { sandboxSessionId: runtimeSessionId }),
    });
  }

  for (const { turnId, replay, fallbackModel } of applied.retried) {
    const what =
      replay === true
        ? "a turn whose session was lost"
        : fallbackModel === undefined
          ? "a limited turn"
          : "a turn whose plan excludes its model";

    yield* afterResponse(
      `${what}'s retry`,
      turnRetryLogged(`runner-events: ${what}`, { ...target, turnId }, replay === true).pipe(
        Effect.annotateLogs({
          agentId: agent.value.id,
          conversationId: target.conversationId,
          turnId,
        }),
      ),
    );
  }

  if (Option.isSome(carrying)) {
    for (const { turnId, lostSequence } of applied.carriedOn) {
      yield* afterResponse(
        "a reconnected turn's carry-on",
        carriedOn(
          routedSessions,
          carrying.value,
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
  }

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
      launch: runner.launch,
    });
  }

  return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, applied.applied);
});

export function runnerEventsApp<R = never>(
  options: RunnerEventsOptions<R> = {},
): WebRoutes<DatabaseServices | SandboxRegistry | GitHubApp | HttpClient.HttpClient | R> {
  const endpoint = runnerEventsEndpoint(options);

  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, RUNNER_EVENTS_PATH, hostedRefusing(endpoint)),
    hostedNotFoundRoute,
  );
}
