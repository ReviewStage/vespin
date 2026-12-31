import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  nativeRouteOfReached,
  readAgent,
  readAgentRouting,
  readNativeHanded,
  recordAgentNativeSession,
  recordAgentRunnerToken,
  recordConversationRuntime,
  recordConversationSwitched,
  recordNativeHanded,
  recordPendingSwitch,
  updateAgentChoice,
} from "@repo/database/models/agent-store";
import { DispatchClaimHeld, underDispatchClaim } from "@repo/database/models/dispatch-claim";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import { latestTurnOf, listMessagesBefore, readRecords } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { requeueRunnerLine, withdrawRunnerLine } from "@repo/database/models/runner-line-store";
import { releaseConversationWaitedTurns, type WaitedTurn } from "@repo/database/models/turn-state";
import { withWriteReceipt } from "@repo/database/models/write-receipts";
import { turnOpeningLine, turnWaitingLines } from "@repo/database/models/writer";
import type { ConversationRuntime } from "@repo/database/storage-vocabulary";
import { AGENT_GOAL_STATE, readGoal } from "@repo/features/agent-goal-model";
import { runtimeModels } from "@repo/features/agent-runtime-models";
import { runtimeTakesMode } from "@repo/features/agent-runtime-modes";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { GOAL_REACH, HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import type { ModelChoice } from "@repo/features/models-wire";
import type { WireValue } from "@repo/wire";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_SWITCH_REFUSAL,
} from "../../events/server-events.js";
import { afterResponse } from "../../http/after-response.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  localAgentRefused,
} from "../../http/http-effect.js";
import { logStoreFailureAmong } from "../../http/store-failure.js";
import { type OfferedModel, providerModelOf } from "../../providers/model-catalog.js";
import { runsInSandbox } from "../machine/in-sandbox.js";
import {
  AgentApiKeyUnreadable,
  AgentCredentialMissing,
  deviceHarnessRefusal,
  placedRuntimeChoice,
} from "./agent-runtime-choice.js";
import { harnessOf } from "./native-runtime.js";
import { permissionModeOf } from "./permission-mode.js";
import { HALT_BEARER, runnerHalted } from "./runtime-sessions.js";
import {
  asSummaryReads,
  type PendingSwitch,
  PendingSwitchSchema,
  pendingSwitchOf,
  turnExecuting,
} from "./switch-pending.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { transcriptMessagesOf } from "./transcript.js";
import { type AgentSwitched, handedToFreshSession, TurnHandedSchema } from "./turn-context.js";

const readHanded = Schema.decodeUnknownResult(TurnHandedSchema);
const writeHanded = Schema.encodeUnknownResult(TurnHandedSchema);
const writePending = Schema.encodeUnknownResult(PendingSwitchSchema);

type Refusal = (typeof SERVER_SWITCH_REFUSAL)[keyof typeof SERVER_SWITCH_REFUSAL];

export function harnessOfModel(model: string): Harness | undefined {
  const named = providerModelOf(model);

  return named === undefined ? undefined : harnessOfProvider(named.provider);
}

const goalRunning = (agent: Agent, from: Harness) =>
  Effect.gen(function* () {
    if (HARNESS_SPEC[from].goal === GOAL_REACH.NONE) return false;
    const target = { userId: agent.userId, conversationId: agent.conversationId };

    const page = yield* listMessagesBefore(
      agent.userId,
      agent.conversationId,
      CODER_TOOL_SET,
      Number.MAX_SAFE_INTEGER,
      AGENT_BOUNDS.MESSAGES_PAGE,
    );

    const messages = yield* transcriptMessagesOf(target, yield* readRecords(page));

    // SAFETY: each is the JSON its row stored, which the wire's transcript message reads, as the route answers it.
    const read = readGoal(
      messages as readonly AgentTranscriptMessage[],
      true,
      HARNESS_SPEC[from].goal,
    );

    return read.goal?.state === AGENT_GOAL_STATE.ACTIVE && read.goal.ended !== true;
  });

export type ReleasedTurnsResumed<R> = (
  released: readonly WaitedTurn[],
) => Effect.Effect<void, StoreFailure, R>;

const waitedTurnsReleased = (agent: Agent) =>
  Effect.gen(function* () {
    const target = targetOf(agent);

    const released = yield* releaseConversationWaitedTurns(target, yield* DateTime.nowAsDate);

    for (const { turnId } of released) {
      const opening = yield* turnOpeningLine(target, turnId);
      const waiting = yield* turnWaitingLines(target, turnId);

      for (const { clientId } of [...Option.toArray(opening), ...waiting]) {
        yield* requeueRunnerLine(agent.userId, agent.id, clientId);
        yield* withdrawRunnerLine(agent.userId, agent.id, clientId);
      }
    }

    return released;
  });

function targetOf(agent: Agent) {
  return { userId: agent.userId, conversationId: agent.conversationId };
}

function stillWaiting(held: WireValue | null | undefined, pending: PendingSwitch): boolean {
  const waiting = Option.getOrUndefined(pendingSwitchOf(held));

  return (
    waiting !== undefined &&
    waiting.to === pending.to &&
    waiting.choice.model === pending.choice.model &&
    waiting.choice.effort === pending.choice.effort &&
    waiting.choice.contextWindow === pending.choice.contextWindow
  );
}

const switchApplied = <R>(
  agent: Agent,
  from: Harness,
  pending: PendingSwitch,
  resumed: ReleasedTurnsResumed<R>,
) =>
  Effect.gen(function* () {
    const target = targetOf(agent);

    const moved = Effect.gen(function* () {
      const latest = yield* hostedStoreOrUnavailable(
        latestTurnOf(agent.userId, agent.conversationId),
      );

      if (turnExecuting(latest)) return undefined;
      const standing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));

      if (harnessOf(Option.getOrUndefined(standing)?.runtime) !== from) {
        return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      }

      if (!stillWaiting(Option.getOrUndefined(standing)?.pendingSwitch, pending)) return undefined;

      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

      const switched: AgentSwitched = {
        from,
        to: pending.to,
        fromModel: agent.model,
      };

      const written = Effect.gen(function* () {
        if (!(yield* recordConversationSwitched(target))) return undefined;

        const held = yield* readNativeHanded(target);
        const handed = Result.getOrElse(readHanded(held ?? {}), () => ({}));
        yield* recordConversationRuntime(agent.userId, agent.id, pending.to);
        yield* updateAgentChoice(agent.userId, agent.id, pending.choice);
        yield* recordAgentNativeSession(agent.userId, agent.id, null);
        yield* recordAgentRunnerToken(agent.userId, agent.id, null);
        const kept = writeHanded({ ...handedToFreshSession(handed), switched });

        if (Result.isSuccess(kept)) yield* recordNativeHanded(target, kept.success);

        return yield* waitedTurnsReleased(agent);
      });

      const released = yield* hostedStoreOrUnavailable(transactionArmingDueChecks(written));

      if (released === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { sessionId, released };
    });

    const applied = yield* underDispatchClaim(agent.conversationId, moved).pipe(
      Effect.tapError(logStoreFailureAmong),
      Effect.catch((failure) => {
        if (failure instanceof DispatchClaimHeld) return Effect.succeed(undefined);

        return Effect.fail("_tag" in failure ? HOSTED_REFUSAL.UNAVAILABLE : failure);
      }),
    );

    if (applied === undefined) return undefined;
    const { sessionId, released } = applied;

    yield* afterResponse(
      "switch: the old harness's runner",
      Effect.gen(function* () {
        if (
          sessionId !== undefined &&
          !(yield* runnerHalted(agent, from, sessionId, HALT_BEARER.KEEP))
        ) {
          yield* Effect.logWarning("switch: the old harness's runner was not ended");
        }

        if (released.length > 0) yield* resumed(released);
      }),
    );

    return true;
  });

const switchCounted = (agent: Agent, from: Harness, pending: PendingSwitch) =>
  Effect.gen(function* () {
    yield* Effect.logInfo(`an agent switched from ${from} to ${pending.to}`).pipe(
      Effect.annotateLogs({ agentId: agent.id }),
    );

    yield* recordServerEvent(
      SERVER_EVENT.AGENT_HARNESS_SWITCH,
      { userId: pending.account, workspaceId: agent.organizationId },
      {
        from,
        to: pending.to,
        agent_kind: agent.kind,
        machine: agent.machine ?? AGENT_MACHINE.VERCEL,
      },
    );
  });

interface SwitchBlocked {
  readonly reason: Refusal;
  readonly refusal: HostedRefusal;
}

const GOAL_BLOCKED: SwitchBlocked = {
  reason: SERVER_SWITCH_REFUSAL.GOAL_RUNNING,
  refusal: HOSTED_REFUSAL.AGENT_NOT_READY,
};

const harnessBlocked = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  to: Harness,
  model: string,
): Effect.fn.Return<SwitchBlocked | undefined, StoreFailure, DatabaseServices> {
  if (!runtimeTakesMode(to, permissionModeOf(agent))) {
    return { reason: SERVER_SWITCH_REFUSAL.MODE, refusal: HOSTED_REFUSAL.PERMISSION_MODE_REFUSED };
  }

  if (!runsInSandbox(agent)) {
    const lacks = yield* deviceHarnessRefusal(agent.userId, agent.deviceId ?? "", to);

    return lacks === undefined
      ? undefined
      : { reason: SERVER_SWITCH_REFUSAL.MAC, refusal: localAgentRefused(lacks) };
  }

  const paid = yield* Effect.result(
    placedRuntimeChoice(agent.userId, agent.organizationId, model, undefined, agent),
  );

  if (Result.isSuccess(paid)) return undefined;
  const { failure } = paid;

  if (failure instanceof AgentApiKeyUnreadable) {
    return {
      reason: SERVER_SWITCH_REFUSAL.NO_PAYER,
      refusal: HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE,
    };
  }

  if (failure instanceof AgentCredentialMissing) {
    return {
      reason: SERVER_SWITCH_REFUSAL.NO_PAYER,
      refusal: credentialMissing(failure.provider),
    };
  }

  return yield* Effect.fail(failure);
});

export const movableModels = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  offered: readonly OfferedModel[],
): Effect.fn.Return<readonly OfferedModel[], StoreFailure, DatabaseServices> {
  const route = Option.getOrUndefined(yield* nativeRouteOfReached(agent.conversationId));
  const own = runtimeModels(offered, route?.runtime, route?.payer);
  const from = harnessOf(route?.runtime);

  if (from === undefined || agent.archivedAt !== null || (yield* goalRunning(agent, from))) {
    return own;
  }

  const others = yield* Effect.forEach(
    Object.values(RUNNER_HARNESS).filter((harness) => harness !== from),
    (to) =>
      Effect.gen(function* () {
        const models = runtimeModels(offered, to);
        const [first] = models;

        if (first === undefined) return [];

        return (yield* harnessBlocked(agent, to, first.id)) === undefined ? models : [];
      }),
  );

  return [...own, ...others.flat()];
});

export const switchedAgent = /* @__PURE__ */ Effect.fn("web/switchedAgent")(function* <R>(
  account: string,
  agent: Agent,
  choice: ModelChoice,
  resumed: ReleasedTurnsResumed<R>,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices | R> {
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const to = harnessOfModel(choice.model);

  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));
  const from = harnessOf(Option.getOrUndefined(routing)?.runtime);

  if (from === undefined || to === undefined || from === to) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const counted = {
    from,
    to,
    agent_kind: agent.kind,
    machine: agent.machine ?? AGENT_MACHINE.VERCEL,
  };

  const refused = ({ reason, refusal }: SwitchBlocked) =>
    Effect.andThen(
      recordServerEvent(
        SERVER_EVENT.AGENT_HARNESS_SWITCH,
        { userId: account, workspaceId: agent.organizationId },
        { ...counted, refused: reason },
      ),
      Effect.fail(refusal),
    );

  const blocked =
    (yield* hostedStoreOrUnavailable(harnessBlocked(agent, to, choice.model))) ??
    ((yield* hostedStoreOrUnavailable(goalRunning(agent, from))) ? GOAL_BLOCKED : undefined);

  if (blocked !== undefined) return yield* refused(blocked);

  const pending: PendingSwitch = { to, choice, account };

  const kept = writePending(pending);

  if (Result.isFailure(kept)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (
    !(yield* hostedStoreOrUnavailable(
      withWriteReceipt(recordPendingSwitch(targetOf(agent), kept.success), (recorded) => recorded),
    ))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* Effect.logInfo(`an agent's switch from ${from} to ${to} is picked`).pipe(
    Effect.annotateLogs({ agentId: agent.id }),
  );

  yield* afterResponse("switch: a picked switch", appliedPendingSwitch(agent, resumed));

  return asSummaryReads(agent, { to, choice });
});

const appliedPendingSwitch = /* @__PURE__ */ Effect.fn("web/appliedPendingSwitch")(function* <R>(
  agent: Agent,
  resumed: ReleasedTurnsResumed<R>,
) {
  const target = targetOf(agent);
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));

  if (Option.isNone(routing) || routing.value.pendingSwitch === null) return;
  const pending = pendingSwitchOf(routing.value.pendingSwitch);
  const from = harnessOf(routing.value.runtime);

  const stands =
    Option.isSome(pending) &&
    from !== undefined &&
    pending.value.to !== from &&
    agent.archivedAt === null &&
    runtimeTakesMode(pending.value.to, permissionModeOf(agent));

  if (!stands) {
    yield* hostedStoreOrUnavailable(recordPendingSwitch(target, null));

    return;
  }

  if (yield* hostedStoreOrUnavailable(goalRunning(agent, from))) return;

  const applied = yield* switchApplied(agent, from, pending.value, resumed);

  if (applied === true) yield* switchCounted(agent, from, pending.value);
});

export const switchedBeforeSend = <R>(
  agent: Agent,
  runtime: ConversationRuntime,
  resumed: ReleasedTurnsResumed<R>,
) =>
  Effect.gen(function* () {
    yield* Effect.result(appliedPendingSwitch(agent, resumed));
    const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));

    if (Option.getOrUndefined(routing)?.runtime === runtime) return Option.none<Agent>();

    return yield* hostedStoreOrUnavailable(readAgent(agent.userId, agent.id));
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning("switch: a picked switch did not apply before a send", cause),
        Option.none<Agent>(),
      ),
    ),
  );

export const agentAfterPendingSwitch = <R>(agent: Agent, resumed: ReleasedTurnsResumed<R>) =>
  appliedPendingSwitch(agent, resumed).pipe(
    Effect.andThen(readAgent(agent.userId, agent.id)),
    Effect.map(Option.getOrElse(() => agent)),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("switch: a waiting switch did not apply", cause), agent),
    ),
  );
