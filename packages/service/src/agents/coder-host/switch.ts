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
import { AGENT_GOAL_STATE, readGoal } from "@repo/features/agent-goal-model";
import {
  AGENT_BOUNDS,
  AGENT_MACHINE,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { GOAL_REACH, HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import type { ModelChoice } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Data, Effect, Option, Result, Schema } from "effect";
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
import { runnerHalted } from "./runtime-sessions.js";
import {
  asSummaryReads,
  type PendingSwitch,
  PendingSwitchSchema,
  pendingSwitchOf,
} from "./switch-pending.js";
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
 * marks the conversation switched where no transcript row says it
 * (`recordConversationSwitched`, the sequence no rewind or fork reaches
 * before, so no client draws anything of it), and writes the
 * conversation's runtime, the agent's model and effort, no native session,
 * and no runner bearer, which retires the old launch's, so nothing its
 * runner posts lands after the switch and every event that does comes from
 * a launch on the new runtime, read by its reader. Last, the switch is kept
 * on the conversation's row (`native_handed`'s `switched`), so the next
 * message opens a fresh session on the new harness, handed the conversation
 * replayed behind the switch's note (`runner-sessions.ts`'s
 * `switchReplay`), once.
 *
 * A switch is never refused for a turn under way: picked then, it waits on
 * the conversation's row (`switch-pending.ts`) and applies as that turn
 * ends, however it ends (`appliedPendingSwitch`, which the queue's hand-on
 * runs at every turn's end), and the words sent meanwhile wait in the
 * agent's queue for the new harness (`steer.ts`). The agent's own row keeps
 * the model its harness runs until then, so the old harness never runs the
 * new model, and its summary answers the pick at once. A later pick
 * replaces the one waiting, and one of the harness it runs on lets it go
 * (`agent-change.ts`), under the conversation's lock this switch takes too,
 * so that pick never lands on a harness that no longer runs it.
 * One due while a goal runs waits until the goal ends, the goal untouched.
 *
 * The history is fitted to the new model's window as the switch applies,
 * with no model asked, so the pick is answered at once: whole where it
 * fits; else the newest steps beside the summary the old harness wrote at
 * its latest compaction, where it compacted and that summary reads and
 * fits; else the newest steps that fit alone. At the next launch every step
 * the replay leaves out is written to a file in the agent's machine,
 * outside the checkout, which the note names, so no step is lost.
 *
 * It is refused, and counted so, where the caller does not control the
 * agent, a goal runs, the new harness takes no such permission mode (never
 * widened to Full access), the agent's Mac runs no such harness, or nothing
 * of the account's pays for the new provider. Behind the workspace's
 * `EXPERIMENT.HARNESS_SWITCH`: off, the caller refuses another provider's
 * model as it always has (`runtimeChoiceRefusal`), and a switch left
 * waiting is let go rather than applied.
 */

const readHanded = Schema.decodeUnknownResult(TurnHandedSchema);
const writeHanded = Schema.encodeUnknownResult(TurnHandedSchema);
const writePending = Schema.encodeUnknownResult(PendingSwitchSchema);

/** A switch applied only while the agent's row still names the model given, read under the conversation's lock. */
interface OnlyFrom {
  readonly model: string;
}

/** A switch whose agent was given another model after its caller read it, which rolls the switch back. */
class SwitchOvertaken extends Data.TaggedError("SwitchOvertaken") {}

/** Why a switch is refused, as counted, and as the caller is told. */
type Refusal = (typeof SERVER_SWITCH_REFUSAL)[keyof typeof SERVER_SWITCH_REFUSAL];

/**
 * Whether the agent's workspace has the switch on, to the harness named:
 * what every caller asks before it hands another provider's model here.
 * Gemini is reached only where the workspace has `EXPERIMENT.GEMINI` on
 * too, so with it off no switch moves an agent there.
 */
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

/** The ids of the conversation a switch writes on. */
function targetOf(agent: Agent) {
  return { userId: agent.userId, conversationId: agent.conversationId };
}

/**
 * The history the switch hands on, measured as it applies, while the old
 * harness's session still stands recorded: fitted to the window the first
 * launch on the new harness fits its replay to, the same the restart's
 * replay is (`runner-sessions.ts`), with no model asked. Note that the
 * oldest steps that do not fit stand as the summary the old harness wrote
 * at its latest compaction, which the agent itself went on from; Claude
 * Code's alone reads, since Codex keeps its own encrypted.
 */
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

/**
 * The switch applied now, as above, where no turn is under way: the old
 * runner halted, the history measured, and the one transaction written,
 * under the conversation's dispatch claim, answering the history it handed
 * on; none, changing nothing, where a turn is under way or a hand-over
 * holds the claim, which the turn it opens applies the switch after. Note that the claim is held throughout, so no message reaches the
 * old harness between the read that finds no turn under way and the
 * session let go.
 */
const switchApplied = (agent: Agent, from: Harness, pending: PendingSwitch, onlyFrom?: OnlyFrom) =>
  Effect.gen(function* () {
    const target = targetOf(agent);

    const moved = Effect.gen(function* () {
      if (yield* hostedStoreOrUnavailable(turnUnderWay(agent))) return undefined;
      const standing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));

      // Note that a switch another caller applied since this one read the agent is let be, read under the claim
      // every switch takes, so its new session is never halted nor its first turn put behind a second mark.
      if (harnessOf(Option.getOrUndefined(standing)?.runtime) !== from) {
        return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      }

      const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

      if (sessionId !== undefined && !(yield* runnerHalted(agent, from, sessionId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      }

      const history = yield* hostedStoreOrUnavailable(historyOf(agent, pending.choice));

      const switched: AgentSwitched = {
        from,
        to: pending.to,
        fromModel: agent.model,
        olderSteps: history.olderSteps,
        ...(history.summary === undefined ? undefined : { summary: history.summary }),
      };

      // Note that the mark goes first, because its write takes the conversation's lock, which every write
      // takes before the agent's row (`writer.ts`'s `chatMessageOfLine`), and a conversation gone changes nothing.
      const written = Effect.gen(function* () {
        if (!(yield* recordConversationSwitched(target))) return false;

        // Note that a pick written since the caller read the agent wins, read under the lock every pick takes, and the switch rolls back.
        if (onlyFrom !== undefined) {
          const now = yield* readAgent(agent.userId, agent.id);

          if (Option.isNone(now) || now.value.model !== onlyFrom.model) {
            return yield* new SwitchOvertaken();
          }
        }

        const held = yield* readNativeHanded(target);
        // Note that what the row holds is kept where it reads, and let go where it does not, as a fresh session's is.
        const handed = Result.getOrElse(readHanded(held ?? {}), () => ({}));
        yield* recordConversationRuntime(agent.userId, agent.id, pending.to);
        yield* updateAgentChoice(agent.userId, agent.id, pending.choice);
        yield* recordAgentNativeSession(agent.userId, agent.id, null);
        // Note that the old launch's bearer is retired here, so nothing its runner posts lands after the switch.
        yield* recordAgentRunnerToken(agent.userId, agent.id, null);
        const kept = writeHanded({ ...handedToFreshSession(handed), switched });

        if (Result.isSuccess(kept)) yield* recordNativeHanded(target, kept.success);

        return true;
      });

      const client = yield* SqlClient.SqlClient;

      // Note that a pick that overtook the switch is answered as one the agent is not ready for, nothing written.
      const committed = yield* hostedStoreOrUnavailable(
        client.withTransaction(written).pipe(
          Effect.map(Option.some),
          Effect.catchTag("SwitchOvertaken", () => Effect.succeed(Option.none<boolean>())),
        ),
      );

      if (Option.isNone(committed)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

      if (!committed.value) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return history;
    });

    // Note that a hand-over holding the claim past the wait opens a turn, whose end applies the switch.
    return yield* underDispatchClaim(agent.conversationId, moved).pipe(
      Effect.tapError(logStoreFailureAmong),
      Effect.catch((failure) => {
        if (failure instanceof DispatchClaimHeld) return Effect.succeed(undefined);

        return Effect.fail("_tag" in failure ? HOSTED_REFUSAL.UNAVAILABLE : failure);
      }),
    );
  });

/** A switch applied, logged and counted under the account that picked it. */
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

/**
 * The agent moved to the choice given, a model of another provider's than
 * its harness runs, as above: at once where no turn is under way, and
 * otherwise as that turn ends, answered as its summary reads it meanwhile,
 * on the choice; refused where it may not be. The caller has checked the
 * choice against the catalog and that the workspace has the switch on,
 * which is asked again here.
 */
export const switchedAgent = /* @__PURE__ */ Effect.fn("web/switchedAgent")(function* (
  account: string,
  agent: Agent,
  choice: ModelChoice,
  onlyFrom?: OnlyFrom,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const to = harnessOfModel(choice.model);

  // Note that the callers ask first, so this answers only a caller that did not, as another provider's model always was.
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

  // Note that a goal under way is refused rather than ended or carried, so a switch never touches a goal; the chip offers none then.
  if (yield* hostedStoreOrUnavailable(goalRunning(agent, from))) {
    return yield* refused(SERVER_SWITCH_REFUSAL.GOAL_RUNNING, HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  const pending: PendingSwitch = { to, choice, account, olderSteps: 0 };
  const history = yield* switchApplied(agent, from, pending, onlyFrom);

  if (history !== undefined) {
    yield* switchCounted(agent, from, pending, history);
    const now = yield* hostedStoreOrUnavailable(readAgent(agent.userId, agent.id));

    return Option.getOrElse(now, () => agent);
  }

  // Note that a repair (`onlyFrom`) never waits on a turn, so it never writes over a pick a member made meanwhile; the next message repairs it.
  if (onlyFrom !== undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  // A turn under way takes the switch at its end, a pick already waiting replaced; its summary reads the pick meanwhile.
  const kept = writePending(pending);

  if (Result.isFailure(kept)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (!(yield* hostedStoreOrUnavailable(recordPendingSwitch(targetOf(agent), kept.success)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* Effect.logInfo(`an agent's switch from ${from} to ${to} waits on its turn`).pipe(
    Effect.annotateLogs({ agentId: agent.id }),
  );

  return asSummaryReads(agent, { to, choice });
});

/**
 * The agent moved onto the harness its own model runs, where its row names
 * a model of another provider's than its conversation's harness, as a pick
 * written before such a pick was read as a switch left it (a Gemini
 * conversation read as no native one); as it stands otherwise. Every launch
 * of such an agent is refused, since no harness runs another's model, and a
 * pick of the same model again changes nothing the client sends, so a
 * member's next message (`messages-procedures.ts`) applies the switch the
 * pick should have, on the model its row names, asked as that member, so
 * one who may not write to the agent switches nothing. The agent is read
 * afresh first, and the switch applies only while its row still names that
 * model, so a pick written meanwhile wins. A switch refused leaves the
 * agent as it is, logged, as does one a turn under way would make wait,
 * which the next message repairs instead.
 */
export const agentOnItsHarness = /* @__PURE__ */ Effect.fn("web/agentOnItsHarness")(function* (
  account: string,
  given: Agent,
) {
  const agent = Option.getOrElse(yield* readAgent(given.userId, given.id), () => given);
  const to = harnessOfModel(agent.model);
  const routing = Option.getOrUndefined(yield* readAgentRouting(agent.userId, agent.id));
  const from = harnessOf(routing?.runtime);

  if (to === undefined || from === undefined || to === from || routing?.pendingSwitch !== null) {
    return agent;
  }

  const choice: ModelChoice = {
    model: agent.model,
    effort: agent.effort,
    contextWindow: agent.contextWindow,
  };

  const switched = yield* Effect.result(
    switchedAgent(account, agent, choice, { model: agent.model }),
  );

  if (Result.isSuccess(switched)) return switched.success;
  yield* Effect.logWarning(
    `switch: an agent whose model runs off its harness stayed on ${from}: ${switched.failure.error}`,
  ).pipe(Effect.annotateLogs({ agentId: agent.id }));

  return Option.getOrElse(yield* readAgent(agent.userId, agent.id), () => agent);
});

/**
 * The switch that waited on the agent's turn applied, now that the turn
 * ended, as `switchedAgent` applies one at once; nothing where none waits,
 * the one `pendingSwitch` names, read off the conversation's row by the
 * caller. One that no longer stands is let go: one that does not read, one
 * of the harness the agent already runs on, one whose new harness no longer
 * takes the agent's mode, and every one where the workspace has turned the
 * switch off. One kept waiting where a goal runs, or where a turn opened
 * again first, applies at that turn's end. Note that a halt that fails
 * leaves it waiting too, for the next turn's end.
 */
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

  // Note that a goal still running keeps the switch waiting, the goal untouched, until a turn's end finds it ended.
  if (yield* hostedStoreOrUnavailable(goalRunning(agent, from))) return;

  const history = yield* switchApplied(agent, from, pending.value);

  if (history !== undefined) yield* switchCounted(agent, from, pending.value, history);
});

/**
 * The agent once the switch that waited on its turn applied
 * (`appliedPendingSwitch`), read again, since the switch moved its model;
 * as it was where the switch still waits or a read fails, which is logged,
 * so the queue goes on to the harness it runs on. What the turn's end runs
 * before it hands the queue on (`agent-queue.ts`'s `PendingSwitchStep`).
 */
export const agentAfterPendingSwitch = (agent: Agent) =>
  appliedPendingSwitch(agent).pipe(
    Effect.andThen(readAgent(agent.userId, agent.id)),
    Effect.map(Option.getOrElse(() => agent)),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning("switch: a waiting switch did not apply", cause), agent),
    ),
  );
