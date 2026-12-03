import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  type AgentArchiveCommitted,
  type AgentCommitted,
  archiveAgentCommitted,
  archiveUnmovedAgent,
  lockedConversation,
  nativeRouteOfReached,
  pinAgentCommitted,
  recordPendingSwitch,
  renameAgentCommitted,
  updateAgentChoiceCommitted,
  updateAgentPermissionModeCommitted,
  updateAgentServersCommitted,
  updateManagerFaceCommitted,
  updateManagerInstructionsCommitted,
} from "@repo/database/models/agent-store";
import {
  archiveAgentOfDoneTask,
  type TaskArchivedAgent,
  type TaskDoneArchive,
} from "@repo/database/models/task-store";
import type { StoreWriter } from "@repo/database/models/writer";
import type { StoredArchive } from "@repo/database/schemas/agent";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import {
  type RuntimeChoiceRefusal,
  runtimeChoiceRefusal,
} from "@repo/features/agent-runtime-models";
import { AGENT_ARCHIVER, type AgentPayer, type AgentRuntime } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelChoice } from "@repo/features/models-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { failureKind } from "@repo/runtime/effect";
import { Data, Effect, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { recordServerEvent, SERVER_AGENT_SETTING, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { runnerChoiceApplied } from "./coder-host/runtime-sessions.js";
import { idleStandingAgents, stoppedForGood } from "./coder-host/stop.js";
import { harnessOfModel, harnessSwitchOn, switchedAgent } from "./coder-host/switch.js";
import { queuedTurnRepublished } from "./coder-host/turn-delivery.js";
import { discardedOrLogged } from "./device-discard.js";
import { archivedInBackground, type SandboxDeleteReach } from "./session-sandboxes.js";

export const AUTOMATIC_ARCHIVE_REASON = {
  RUN_FINISHED: "Automation run finished",
} as const;

export type AutomaticArchiveReason =
  (typeof AUTOMATIC_ARCHIVE_REASON)[keyof typeof AUTOMATIC_ARCHIVE_REASON];

export interface AgentChanges {
  readonly title?: string | undefined;
  readonly pinned?: boolean | undefined;
  readonly position?: string | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly face?: ManagerFace | undefined;
  readonly instructions?: string | undefined;
}

class AgentChangeLost extends Data.TaggedError("AgentChangeLost") {}

/** A pick its caller read as one of the agent's own harness, whose harness a switch moved before the pick's lock was taken; nothing written. */
export class ChoiceOffHarness extends Data.TaggedError("ChoiceOffHarness") {}

/** A choice no harness the agent may move to runs, as `runtimeChoiceRefusal` names it on the harness it runs on; nothing written. */
export class ChoiceRefused extends Data.TaggedError("ChoiceRefused")<{
  readonly runtime: AgentRuntime | undefined;
  readonly refusal: RuntimeChoiceRefusal;
}> {}

/** How a choice of model reaches the agent: written on the harness it runs on, or by a switch to the harness the model runs on. */
export const CHOICE_ROUTE = {
  PICK: "pick",
  SWITCH: "switch",
} as const;

/** A choice's way to the agent, with the harness that will run it and, for a pick, the payer that harness runs on. */
type ChoiceRoute =
  | {
      readonly kind: typeof CHOICE_ROUTE.PICK;
      readonly runtime: AgentRuntime | undefined;
      readonly payer: AgentPayer | null | undefined;
    }
  | { readonly kind: typeof CHOICE_ROUTE.SWITCH; readonly runtime: AgentRuntime };

const choiceStandsOnHarness = (agent: Agent, choice: ModelChoice) =>
  Effect.gen(function* () {
    yield* lockedConversation(agent.conversationId);
    const route = Option.getOrUndefined(yield* nativeRouteOfReached(agent.conversationId));

    if (runtimeChoiceRefusal(route?.runtime, choice, route?.payer) !== undefined) {
      return yield* new ChoiceOffHarness();
    }

    if (route?.switchPending === true) {
      yield* recordPendingSwitch(
        { userId: agent.userId, conversationId: agent.conversationId },
        null,
      );
    }
  });

function settingsMoved(agent: Agent, choice: ModelChoice) {
  return [
    ...(choice.model === agent.model ? [] : [SERVER_AGENT_SETTING.MODEL]),
    ...(choice.effort === agent.effort ? [] : [SERVER_AGENT_SETTING.EFFORT]),
  ];
}

/** The changes written in one transaction, with a pick of model first where one is given (`agentChoiceWritten`), re-checked under the conversation's lock; one the store drops rolls them all back. */
const writtenChanges = (
  userId: string,
  agent: Agent,
  changes: AgentChanges,
  choice?: ModelChoice,
) =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const kept = (changed: Option.Option<AgentCommitted>) =>
          Option.isSome(changed)
            ? Effect.succeed(changed.value)
            : Effect.fail(new AgentChangeLost());

        const { title, pinned, position, disabledServers, permissionMode, face } = changes;
        const { instructions } = changes;
        let last: AgentCommitted = { agent };

        if (choice !== undefined) {
          yield* choiceStandsOnHarness(agent, choice);
          last = yield* kept(yield* updateAgentChoiceCommitted(userId, agent.id, choice));
        }

        if (title !== undefined) {
          last = yield* kept(
            yield* renameAgentCommitted(userId, agent.id, title.length === 0 ? null : title),
          );
        }

        if (pinned !== undefined) {
          last = yield* kept(yield* pinAgentCommitted(userId, agent.id, pinned, position));
        }

        if (disabledServers !== undefined) {
          last = yield* kept(yield* updateAgentServersCommitted(userId, agent.id, disabledServers));
        }

        if (permissionMode !== undefined) {
          last = yield* kept(
            yield* updateAgentPermissionModeCommitted(userId, agent.id, permissionMode),
          );
        }

        if (face !== undefined) {
          last = yield* kept(yield* updateManagerFaceCommitted(userId, agent.id, face));
        }

        if (instructions !== undefined) {
          last = yield* kept(
            yield* updateManagerInstructionsCommitted(
              userId,
              agent.id,
              instructions.length === 0 ? null : instructions,
            ),
          );
        }

        return last;
      }),
    ),
  );

/** The changes written as `writtenChanges` writes them; none where the agent is gone. */
const changesOrGone = (userId: string, agent: Agent, changes: AgentChanges, choice?: ModelChoice) =>
  writtenChanges(userId, agent, changes, choice).pipe(
    Effect.map(Option.some),
    Effect.catchTag("AgentChangeLost", () => Effect.succeed(Option.none<AgentCommitted>())),
  );

/**
 * The agent's changes but its model written, in one transaction, as above;
 * none where the agent is gone. A model goes through `agentChoiceWritten`.
 * A change of its permission mode hands the agent's queued turn on again
 * once it commits (`queuedTurnRepublished`), for a launch in the mode that
 * stands, since the turn's last delivery may have been acknowledged for a
 * launch on the mode before, which takes no message that starts a turn. A
 * publish that fails is said in the log, and the change stands.
 */
export const changedAgent = (userId: string, agent: Agent, changes: AgentChanges) =>
  Effect.tap(changesOrGone(userId, agent, changes), (changed) =>
    Option.isSome(changed) && changes.permissionMode !== undefined
      ? queuedTurnRepublished({ userId: agent.userId, conversationId: agent.conversationId }).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `a queued turn was not handed on past a permission mode's change: ${failureKind(failure)}`,
            ),
          ),
        )
      : Effect.void,
  );

/**
 * The way a choice of model reaches the agent, read off its conversation's
 * route: a pick where the harness it runs on runs the model
 * (`runtimeChoiceRefusal`), a switch where another provider's harness runs
 * it and the agent's workspace has the switch on for that harness, and
 * refused otherwise, with what the harness it runs on refuses it for.
 */
export const choiceRouteOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  choice: Pick<ModelChoice, "model" | "contextWindow">,
): Effect.fn.Return<ChoiceRoute, StoreFailure | ChoiceRefused, DatabaseServices> {
  const route = Option.getOrUndefined(yield* nativeRouteOfReached(agent.conversationId));
  const refusal = runtimeChoiceRefusal(route?.runtime, choice, route?.payer);

  if (refusal === undefined) {
    return { kind: CHOICE_ROUTE.PICK, runtime: route?.runtime, payer: route?.payer };
  }

  const to = harnessOfModel(choice.model);

  const switching =
    route !== undefined &&
    to !== undefined &&
    to !== route.runtime &&
    runtimeChoiceRefusal(to, choice) === undefined &&
    (yield* harnessSwitchOn(agent, to));

  if (switching) return { kind: CHOICE_ROUTE.SWITCH, runtime: to };

  return yield* new ChoiceRefused({ runtime: route?.runtime, refusal });
});

/**
 * The pick written on the harness the agent runs on with the other changes
 * given, in one transaction (`writtenChanges`), handed to its runner, and
 * counted; none where the agent is gone.
 */
const pickedChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  choice: ModelChoice,
  changes: AgentChanges,
) {
  const written = yield* changesOrGone(userId, agent, changes, choice);

  if (Option.isNone(written)) return written;
  yield* runnerChoiceApplied(written.value.agent);

  for (const changed of settingsMoved(agent, choice)) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_SETTINGS_CHANGE,
      { userId, workspaceId: agent.organizationId },
      { changed },
    );
  }

  return written;
});

/**
 * The agent given the model chosen, by the one way any caller writes an
 * agent's model, so its model and its conversation's harness never
 * disagree (`switch.ts`): written as a pick where the harness it runs on
 * runs it, re-checked under the conversation's lock; moved by a switch to
 * the model's harness where another provider's runs it, at once or at the
 * end of the turn under way; refused otherwise, as `choiceRouteOf` reads
 * it. The other changes given are written with a pick in its transaction,
 * and after a switch, as a switch is written apart. Answers the agent as it
 * then stands, none where it is gone.
 * `[check: scripts/repository-checks.sh]` nothing outside this module and
 * `switch.ts` imports the store's writes of an agent's model or its
 * conversation's harness.
 */
export const agentChoiceWritten = /* @__PURE__ */ Effect.fnUntraced(function* (
  account: string,
  agent: Agent,
  choice: ModelChoice,
  changes: AgentChanges = {},
) {
  const route = yield* choiceRouteOf(agent, choice);

  if (route.kind === CHOICE_ROUTE.PICK) {
    return yield* pickedChoice(account, agent, choice, changes);
  }

  const switched = yield* switchedAgent(account, agent, choice);

  return yield* changedAgent(account, switched, changes);
});

/** A change answered in the hosted vocabulary: a choice refused or overtaken by a switch as an invalid request, a store failure as an outage, and a refusal of the switch's as it is. */
export function hostedChange<A, R>(
  change: Effect.Effect<A, StoreFailure | ChoiceOffHarness | ChoiceRefused | HostedRefusal, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return Effect.flatMap(Effect.result(change), (result) => {
    if (Result.isSuccess(result)) return Effect.succeed(result.success);
    const { failure } = result;

    if (failure instanceof ChoiceOffHarness || failure instanceof ChoiceRefused) {
      return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    return "_tag" in failure
      ? hostedStoreOrUnavailable(Effect.fail(failure))
      : Effect.fail(failure);
  });
}

export const archivedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SandboxDeleteReach,
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Agent,
  archived: boolean,
  archivedBy: StoredArchive,
) {
  if (archived && isChiefOfStaff(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (archived) yield* stoppedForGood(writer, userId, agent);

  const written: Option.Option<AgentArchiveCommitted> = yield* hostedStoreOrUnavailable(
    archiveAgentCommitted(userId, agent.id, archived, archivedBy),
  );

  if (!archived || Option.isNone(written)) return written;
  yield* archivedInBackground(reach, [agent]);

  if (written.value.archivedNow) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_ARCHIVE,
      { userId, workspaceId: agent.organizationId },
      { agent_kind: agent.kind },
    );
  }

  return written;
});

export const doneTaskArchive = (archivedBy: StoredArchive, stopped: ReadonlySet<string>) =>
  ({
    archivedBy,
    idle: (agents) =>
      Effect.map(idleStandingAgents(agents), (idle) =>
        stopped.size === 0 ? idle : new Set([...idle, ...stopped]),
      ),
  }) satisfies TaskDoneArchive<DatabaseServices>;

export const archivedWithTaskLetGo = (
  reach: SandboxDeleteReach,
  archived: readonly TaskArchivedAgent[],
) => (archived.length > 0 ? archivedInBackground(reach, archived) : Effect.void);

export const archivedWithDoneTask = (userId: string, taskId: string, agentId: string) =>
  Effect.flatMap(archiveAgentOfDoneTask(userId, taskId, agentId, idleStandingAgents), (archived) =>
    Effect.forEach(archived, discardedOrLogged, { discard: true }),
  );

export const archivedUnmovedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "id" | "userId">,
  seenSeq: number,
  reason: AutomaticArchiveReason,
) {
  const archivedBy = { by: AGENT_ARCHIVER.APP, userId: agent.userId, reason } as const;
  const archived = yield* archiveUnmovedAgent(agent.userId, agent.id, seenSeq, archivedBy);
  const discarded = archived ? yield* discardedOrLogged(agent) : true;

  return { archived, discarded };
});
