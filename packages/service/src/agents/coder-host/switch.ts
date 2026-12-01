import type { Harness } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  readAgent,
  readAgentRouting,
  readNativeHanded,
  recordAgentNativeSession,
  recordAgentRunnerToken,
  recordConversationRuntime,
  recordNativeHanded,
  updateAgentChoice,
} from "@repo/database/models/agent-store";
import { DispatchClaimHeld, underDispatchClaim } from "@repo/database/models/dispatch-claim";
import { latestTurnsOf, listMessagesBefore } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { workspaceExperimentOn } from "@repo/database/models/workspace-experiment-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { AGENT_GOAL_STATE, readGoal } from "@repo/features/agent-goal-model";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { GOAL_REACH, HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import type { ModelChoice } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_SWITCH_HISTORY,
  SERVER_SWITCH_REFUSAL,
} from "../../events/server-events.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  localAgentRefused,
} from "../../http/http-effect.js";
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
import { type SummaryModelOf, summarizeSteps } from "./replay-summary.js";
import { runnerHalted } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { transcriptMessagesOf } from "./transcript.js";
import { type AgentSwitched, handedToFreshSession, TurnHandedSchema } from "./turn-context.js";

/**
 * switch.ts -- a coding agent moved mid-chat to another provider's model, and so to that provider's harness, going on in a fresh session there with its conversation as history.
 *
 * Built as `/clear` is (`clear.ts`): the agent keeps its sandbox, its
 * checkout, its branch, its task, and everything it said; only the old
 * harness's session is let go, its runner ended first, keeping its
 * sandbox, under the conversation's dispatch claim. Then one transaction
 * writes the `/clear` mark naming the two harnesses (`SessionClearedMark`'s
 * `switched`), the conversation's runtime, the agent's model and effort, no
 * native session, and no runner bearer, which retires the old launch's, so
 * nothing its runner posts lands after the switch and every event that does
 * comes from a launch on the new runtime, read by its reader. Last, the
 * switch is kept on the conversation's row (`native_handed`'s `switched`),
 * so the next message opens a fresh session on the new harness, handed the
 * conversation replayed behind the switch's note (`runner-sessions.ts`'s
 * `switchReplay`), once.
 *
 * The history is fitted to the new model's window before anything changes:
 * where the oldest steps do not fit, they are summarized on the account's
 * own API key (`productionSummaryModel`), so a summary that fails changes
 * nothing; and at the next launch every step the replay leaves out is
 * written to a file in the agent's machine, outside the checkout, which the
 * note names, so no step is lost, whoever pays.
 *
 * It is refused, and counted so, where the caller does not control the
 * agent, a turn or a goal runs, the new harness takes no such permission
 * mode (never widened to Full access), the agent's Mac runs no such
 * harness, or nothing of the account's pays for the new provider. Behind
 * the workspace's `EXPERIMENT.HARNESS_SWITCH`: off, the caller refuses
 * another provider's model as it always has (`runtimeChoiceRefusal`).
 */

const readHanded = Schema.decodeUnknownResult(TurnHandedSchema);
const writeHanded = Schema.encodeUnknownResult(TurnHandedSchema);

/** Why a switch is refused, as counted, and as the caller is told. */
type Refusal = (typeof SERVER_SWITCH_REFUSAL)[keyof typeof SERVER_SWITCH_REFUSAL];

/** Whether the agent's workspace has the switch on: what every caller asks before it hands another provider's model here. */
export const harnessSwitchOn = (agent: Pick<Agent, "organizationId">) =>
  workspaceExperimentOn(agent.organizationId, EXPERIMENT.HARNESS_SWITCH);

/** The harness a model runs on, by its provider; none for a model the catalog does not name. */
export function harnessOfModel(model: string): Harness | undefined {
  const named = providerModelOf(model);

  return named === undefined ? undefined : harnessOfProvider(named.provider);
}

/**
 * Whether the agent's goal still runs, as its transcript's newest page
 * leaves it (`readGoal`): one its harness keeps across turns, active and
 * not ended; a page that does not read counts as one running. Note that a
 * harness that runs a goal only through the turn it was set in is caught as
 * a turn under way, and that a goal set before the newest page is read as
 * that page's moves of it leave it (`older`).
 */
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

    // Note that a page the vocabulary refuses says nothing of the goal, so it reads as one running, and the switch waits.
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

/** Whether the agent's newest turn is under way. */
const turnUnderWay = (agent: Agent) =>
  Effect.map(
    latestTurnsOf(agent.userId, [agent.conversationId]),
    (latest) => latest.get(agent.conversationId)?.settledAt === null,
  );

/** How the switch handed the agent its history, as counted. */
function historyCounted(history: SwitchHistory) {
  if (history.olderSteps === 0) return SERVER_SWITCH_HISTORY.VERBATIM;

  return history.summary === undefined
    ? SERVER_SWITCH_HISTORY.FILE
    : SERVER_SWITCH_HISTORY.SUMMARIZED;
}

/**
 * The agent moved to the choice given, a model of another provider's than
 * its harness runs, as above; refused where it may not be. The caller has
 * checked the choice against the catalog and that the workspace has the
 * switch on, which is asked again here.
 */
export const switchedAgent = /* @__PURE__ */ Effect.fn("web/switchedAgent")(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
  choice: ModelChoice,
  summaryModel: SummaryModelOf | undefined,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  // Note that the callers ask first, so this answers only a caller that did not, as another provider's model always was.
  if (!(yield* hostedStoreOrUnavailable(harnessSwitchOn(agent)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));
  const from = harnessOf(Option.getOrUndefined(routing)?.runtime);
  const to = harnessOfModel(choice.model);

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

  // An agent on its starter's own GitHub token takes words from its starter alone, and so is switched by them alone.
  if (!controlsAgent(account, agent)) {
    return yield* refused(SERVER_SWITCH_REFUSAL.NOT_PERMITTED, HOSTED_REFUSAL.NOT_PERMITTED);
  }

  yield* admitsPlanWriter(account, agent);

  // Note that a mode the new harness does not take is refused rather than widened, so no switch reaches Full access on its own.
  if (!harnessTakesMode(to, permissionModeOf(agent))) {
    return yield* refused(SERVER_SWITCH_REFUSAL.MODE, HOSTED_REFUSAL.PERMISSION_MODE_REFUSED);
  }

  if (agent.machine === AGENT_MACHINE.DEVICE) {
    // Note that an agent pinned to no device names none, which runs no harness.
    const lacks = yield* hostedStoreOrUnavailable(
      deviceHarnessRefusal(agent.userId, agent.deviceId ?? "", to),
    );

    if (lacks !== undefined)
      return yield* refused(SERVER_SWITCH_REFUSAL.MAC, localAgentRefused(lacks));
  } else {
    // Note that a cloud agent's next launch chooses its payer afresh, so this asks only that one stands for the new provider.
    const paid = yield* Effect.result(agentRuntimeChoice(agent.userId, choice.model));

    if (Result.isFailure(paid)) {
      const failure = paid.failure;

      if (!(failure instanceof AgentCredentialMissing)) {
        return yield* hostedStoreOrUnavailable(Effect.fail(failure));
      }

      return yield* refused(SERVER_SWITCH_REFUSAL.NO_PAYER, credentialMissing(failure.provider));
    }
  }

  // Note that a turn or a goal under way is refused rather than stopped, so a switch never cuts work short.
  const busy = (yield* hostedStoreOrUnavailable(turnUnderWay(agent)))
    ? SERVER_SWITCH_REFUSAL.TURN_RUNNING
    : (yield* hostedStoreOrUnavailable(goalRunning(agent, from)))
      ? SERVER_SWITCH_REFUSAL.GOAL_RUNNING
      : undefined;

  if (busy !== undefined) return yield* refused(busy, HOSTED_REFUSAL.AGENT_NOT_READY);

  // The history is fitted to the window the first launch on the new harness fits its replay to, the same
  // the restart's replay is (`runner-sessions.ts`), and its oldest steps summarized, before anything changes.
  const windowTokens = contextWindowOf(
    [],
    choice.model,
    choice.contextWindow ?? agent.contextWindow,
  );

  const model =
    summaryModel === undefined
      ? undefined
      : yield* summaryModel(agent.userId, choice, choice.effort);

  const history = yield* hostedStoreOrUnavailable(
    switchHistoryOf(agent, windowTokens, (dropped, earlier) =>
      model === undefined
        ? Effect.succeed(Option.none())
        : summarizeSteps(model, dropped, windowTokens, earlier),
    ),
  );

  const switched: AgentSwitched = {
    from,
    to,
    fromModel: agent.model,
    olderSteps: history.olderSteps,
    ...(history.summary === undefined ? undefined : { summary: history.summary }),
  };

  const target = { userId: agent.userId, conversationId: agent.conversationId };

  // Note that the switch holds the conversation's dispatch claim throughout, so no message reaches the
  // old harness between the read that finds no turn under way and the session let go.
  const moved = Effect.gen(function* () {
    if (yield* hostedStoreOrUnavailable(turnUnderWay(agent))) {
      return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
    }

    const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

    if (sessionId !== undefined && !(yield* runnerHalted(agent, from, sessionId))) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }

    const store = yield* writer;

    // Note that the mark goes first, because its write takes the conversation's lock, which every write
    // takes before the agent's row (`writer.ts`'s `chatMessageOfLine`), and a conversation gone changes nothing.
    const written = Effect.gen(function* () {
      const marked = yield* store.markSessionCleared(target, { from, to });

      if (Result.isFailure(marked)) return marked;
      const held = yield* readNativeHanded(target);
      // Note that what the row holds is kept where it reads, and let go where it does not, as a fresh session's is.
      const handed = Result.getOrElse(readHanded(held ?? {}), () => ({}));
      yield* recordConversationRuntime(agent.userId, agent.id, to);
      yield* updateAgentChoice(agent.userId, agent.id, choice);
      yield* recordAgentNativeSession(agent.userId, agent.id, null);
      // Note that the old launch's bearer is retired here, so nothing its runner posts lands after the switch.
      yield* recordAgentRunnerToken(agent.userId, agent.id, null);
      const kept = writeHanded({ ...handedToFreshSession(handed), switched });

      if (Result.isSuccess(kept)) yield* recordNativeHanded(target, kept.success);

      return marked;
    });

    const client = yield* SqlClient.SqlClient;
    const marked = yield* hostedStoreOrUnavailable(client.withTransaction(written));

    if (Result.isFailure(marked)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  });

  // Note that messages that kept the claim past a send's own wait read as an agent at work.
  yield* underDispatchClaim(agent.conversationId, moved).pipe(
    Effect.mapError((failure) => {
      if (failure instanceof DispatchClaimHeld) return HOSTED_REFUSAL.AGENT_NOT_READY;

      return "_tag" in failure ? HOSTED_REFUSAL.UNAVAILABLE : failure;
    }),
  );

  yield* Effect.logInfo(`an agent switched from ${from} to ${to}`).pipe(
    Effect.annotateLogs({ agentId: agent.id }),
  );

  yield* recordServerEvent(
    SERVER_EVENT.AGENT_HARNESS_SWITCH,
    { userId: account, workspaceId: agent.organizationId },
    { ...counted, history: historyCounted(history), older_steps: history.olderSteps },
  );

  const now = yield* hostedStoreOrUnavailable(readAgent(agent.userId, agent.id));

  return Option.getOrElse(now, () => agent);
});
