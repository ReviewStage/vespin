import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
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
import { latestCompactSummary } from "@repo/database/models/claude-session-entries";
import { DispatchClaimHeld, underDispatchClaim } from "@repo/database/models/dispatch-claim";
import { latestTurnsOf, listMessagesBefore } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { workspaceExperimentOn } from "@repo/database/models/workspace-experiment-store";
import type { ConversationRuntime } from "@repo/database/storage-vocabulary";
import { AGENT_GOAL_STATE, readGoal } from "@repo/features/agent-goal-model";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { GOAL_REACH, HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import type { ModelChoice } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import type { WireValue } from "@repo/wire";
import { Effect, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_SWITCH_HISTORY,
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
import { providerModelOf } from "../../providers/model-catalog.js";
import { admitsPlanWriter, controlsAgent } from "../agent-reach.js";
import {
  AgentCredentialMissing,
  agentRuntimeChoice,
  deviceHarnessRefusal,
} from "./agent-runtime-choice.js";
import { contextWindowOf } from "./context.js";
import { harnessOf } from "./native-runtime.js";
import { harnessTakesMode, permissionModeOf } from "./permission-mode.js";
import { type SwitchHistory, switchHistoryOf } from "./replay.js";
import { HALT_BEARER, runnerHalted } from "./runtime-sessions.js";
import {
  asSummaryReads,
  type PendingSwitch,
  PendingSwitchSchema,
  pendingSwitchOf,
} from "./switch-pending.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { transcriptMessagesOf } from "./transcript.js";
import { type AgentSwitched, handedToFreshSession, TurnHandedSchema } from "./turn-context.js";

const readHanded = Schema.decodeUnknownResult(TurnHandedSchema);
const writeHanded = Schema.encodeUnknownResult(TurnHandedSchema);
const writePending = Schema.encodeUnknownResult(PendingSwitchSchema);

type Refusal = (typeof SERVER_SWITCH_REFUSAL)[keyof typeof SERVER_SWITCH_REFUSAL];

export const harnessSwitchOn = (agent: Pick<Agent, "organizationId">, to: Harness | undefined) =>
  Effect.gen(function* () {
    if (!(yield* workspaceExperimentOn(agent.organizationId, EXPERIMENT.HARNESS_SWITCH))) {
      return false;
    }

    return (
      to !== RUNNER_HARNESS.GEMINI ||
      (yield* workspaceExperimentOn(agent.organizationId, EXPERIMENT.GEMINI))
    );
  });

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

    if (!page.ok) return true;

    const messages = yield* transcriptMessagesOf(target, page.value);

    // SAFETY: each is the JSON its row stored, which the wire's transcript message reads, as the route answers it.
    const read = readGoal(
      messages as readonly AgentTranscriptMessage[],
      true,
      HARNESS_SPEC[from].goal,
    );

    return read.goal?.state === AGENT_GOAL_STATE.ACTIVE && read.goal.ended !== true;
  });

const turnUnderWay = (agent: Agent) =>
  Effect.map(
    latestTurnsOf(agent.userId, [agent.conversationId]),
    (latest) => latest.get(agent.conversationId)?.settledAt === null,
  );

function historyCounted(history: SwitchHistory) {
  if (history.olderSteps === 0) return SERVER_SWITCH_HISTORY.VERBATIM;

  return history.summary === undefined
    ? SERVER_SWITCH_HISTORY.FILE
    : SERVER_SWITCH_HISTORY.SUMMARIZED;
}

function targetOf(agent: Agent) {
  return { userId: agent.userId, conversationId: agent.conversationId };
}

const historyOf = (agent: Agent, choice: ModelChoice) =>
  Effect.gen(function* () {
    const windowTokens = contextWindowOf(
      [],
      choice.model,
      choice.contextWindow ?? agent.contextWindow,
    );

    const routing = yield* readAgentRouting(agent.userId, agent.id);
    const session = Option.getOrUndefined(routing)?.nativeSession ?? null;

    const compacted =
      session === null
        ? undefined
        : yield* latestCompactSummary(agent.userId, agent.conversationId, session);

    return yield* switchHistoryOf(agent, windowTokens, compacted);
  });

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

const switchApplied = (agent: Agent, from: Harness, pending: PendingSwitch) =>
  Effect.gen(function* () {
    const target = targetOf(agent);

    const moved = Effect.gen(function* () {
      if (yield* hostedStoreOrUnavailable(turnUnderWay(agent))) return undefined;
      const standing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));

      if (harnessOf(Option.getOrUndefined(standing)?.runtime) !== from) {
        return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      }

      if (!stillWaiting(Option.getOrUndefined(standing)?.pendingSwitch, pending)) return undefined;

      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));
      const history = yield* hostedStoreOrUnavailable(historyOf(agent, pending.choice));

      const switched: AgentSwitched = {
        from,
        to: pending.to,
        fromModel: agent.model,
        olderSteps: history.olderSteps,
        ...(history.summary === undefined ? undefined : { summary: history.summary }),
      };

      const written = Effect.gen(function* () {
        if (!(yield* recordConversationSwitched(target))) return false;

        const held = yield* readNativeHanded(target);
        const handed = Result.getOrElse(readHanded(held ?? {}), () => ({}));
        yield* recordConversationRuntime(agent.userId, agent.id, pending.to);
        yield* updateAgentChoice(agent.userId, agent.id, pending.choice);
        yield* recordAgentNativeSession(agent.userId, agent.id, null);
        yield* recordAgentRunnerToken(agent.userId, agent.id, null);
        const kept = writeHanded({ ...handedToFreshSession(handed), switched });

        if (Result.isSuccess(kept)) yield* recordNativeHanded(target, kept.success);

        return true;
      });

      const client = yield* SqlClient.SqlClient;

      if (!(yield* hostedStoreOrUnavailable(client.withTransaction(written)))) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      return { history, sessionId };
    });

    const applied = yield* underDispatchClaim(agent.conversationId, moved).pipe(
      Effect.tapError(logStoreFailureAmong),
      Effect.catch((failure) => {
        if (failure instanceof DispatchClaimHeld) return Effect.succeed(undefined);

        return Effect.fail("_tag" in failure ? HOSTED_REFUSAL.UNAVAILABLE : failure);
      }),
    );

    if (applied === undefined) return undefined;
    const { sessionId } = applied;

    if (sessionId !== undefined) {
      yield* afterResponse(
        "switch: the old harness's runner",
        Effect.flatMap(runnerHalted(agent, from, sessionId, HALT_BEARER.KEEP), (halted) =>
          halted
            ? Effect.void
            : Effect.logWarning("switch: the old harness's runner was not ended"),
        ),
      );
    }

    return applied.history;
  });

const switchCounted = (
  agent: Agent,
  from: Harness,
  pending: PendingSwitch,
  history: SwitchHistory,
) =>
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
        history: historyCounted(history),
        older_steps: history.olderSteps,
      },
    );
  });

export const switchedAgent = /* @__PURE__ */ Effect.fn("web/switchedAgent")(function* (
  account: string,
  agent: Agent,
  choice: ModelChoice,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const to = harnessOfModel(choice.model);

  if (!(yield* hostedStoreOrUnavailable(harnessSwitchOn(agent, to)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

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

  const refused = (reason: Refusal, refusal: HostedRefusal) =>
    Effect.andThen(
      recordServerEvent(
        SERVER_EVENT.AGENT_HARNESS_SWITCH,
        { userId: account, workspaceId: agent.organizationId },
        { ...counted, refused: reason },
      ),
      Effect.fail(refusal),
    );

  if (!controlsAgent(account, agent)) {
    return yield* refused(SERVER_SWITCH_REFUSAL.NOT_PERMITTED, HOSTED_REFUSAL.NOT_PERMITTED);
  }

  yield* admitsPlanWriter(account, agent);

  if (!harnessTakesMode(to, permissionModeOf(agent))) {
    return yield* refused(SERVER_SWITCH_REFUSAL.MODE, HOSTED_REFUSAL.PERMISSION_MODE_REFUSED);
  }

  if (agent.machine === AGENT_MACHINE.DEVICE) {
    const lacks = yield* hostedStoreOrUnavailable(
      deviceHarnessRefusal(agent.userId, agent.deviceId ?? "", to),
    );

    if (lacks !== undefined)
      return yield* refused(SERVER_SWITCH_REFUSAL.MAC, localAgentRefused(lacks));
  } else {
    const paid = yield* Effect.result(agentRuntimeChoice(agent.userId, choice.model));

    if (Result.isFailure(paid)) {
      const failure = paid.failure;

      if (!(failure instanceof AgentCredentialMissing)) {
        return yield* hostedStoreOrUnavailable(Effect.fail(failure));
      }

      return yield* refused(SERVER_SWITCH_REFUSAL.NO_PAYER, credentialMissing(failure.provider));
    }
  }

  if (yield* hostedStoreOrUnavailable(goalRunning(agent, from))) {
    return yield* refused(SERVER_SWITCH_REFUSAL.GOAL_RUNNING, HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  const pending: PendingSwitch = { to, choice, account, olderSteps: 0 };

  const kept = writePending(pending);

  if (Result.isFailure(kept)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (!(yield* hostedStoreOrUnavailable(recordPendingSwitch(targetOf(agent), kept.success)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* Effect.logInfo(`an agent's switch from ${from} to ${to} is picked`).pipe(
    Effect.annotateLogs({ agentId: agent.id }),
  );

  yield* afterResponse("switch: a picked switch", appliedPendingSwitch(agent));

  return asSummaryReads(agent, { to, choice });
});

const appliedPendingSwitch = /* @__PURE__ */ Effect.fn("web/appliedPendingSwitch")(function* (
  agent: Agent,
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
    harnessTakesMode(pending.value.to, permissionModeOf(agent)) &&
    (yield* hostedStoreOrUnavailable(harnessSwitchOn(agent, pending.value.to)));

  if (!stands) {
    yield* hostedStoreOrUnavailable(recordPendingSwitch(target, null));

    return;
  }

  if (yield* hostedStoreOrUnavailable(goalRunning(agent, from))) return;

  const history = yield* switchApplied(agent, from, pending.value);

  if (history !== undefined) yield* switchCounted(agent, from, pending.value, history);
});

export const switchedBeforeSend = (agent: Agent, runtime: ConversationRuntime) =>
  Effect.gen(function* () {
    yield* Effect.result(appliedPendingSwitch(agent));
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

export const agentAfterPendingSwitch = (agent: Agent) =>
  appliedPendingSwitch(agent).pipe(
    Effect.andThen(readAgent(agent.userId, agent.id)),
    Effect.map(Option.getOrElse(() => agent)),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("switch: a waiting switch did not apply", cause), agent),
    ),
  );
