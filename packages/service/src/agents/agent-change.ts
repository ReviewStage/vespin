import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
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
  updateManagerBackgroundCommitted,
  updateManagerCredentialSourceCommitted,
  updateManagerFaceCommitted,
  updateManagerInstructionsCommitted,
  updateManagerPersonalNameCommitted,
} from "@repo/database/models/agent-store";
import {
  archiveAgentOfDoneTask,
  type TaskArchivedAgent,
  type TaskDoneArchive,
} from "@repo/database/models/task-store";
import { writeReceiptKept } from "@repo/database/models/write-receipts";
import type { StoreWriter } from "@repo/database/models/writer";
import type { StoredArchive } from "@repo/database/schemas/agent";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import {
  type RuntimeChoiceRefusal,
  runtimeChoiceRefusal,
} from "@repo/features/agent-runtime-models";
import {
  AGENT_ARCHIVER,
  AGENT_KIND,
  type AgentCredentialSource,
  type AgentPayer,
  type AgentRuntime,
} from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelChoice } from "@repo/features/models-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { failureKind } from "@repo/runtime/effect";
import type { ManagerBackground } from "@repo/wire/agents";
import { Data, Effect, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { recordServerEvent, SERVER_AGENT_SETTING, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import {
  refreshAgentLiveActivitiesAfterResponse,
  refreshAgentThreadsAfterResponse,
  refreshManagedLiveActivitiesAfterResponse,
} from "../push/live-activities.js";
import { resumedWithQueue } from "./coder-host/agent-queue.js";
import { runnerChoiceApplied } from "./coder-host/runtime-sessions.js";
import { idleStandingAgents, stoppedForGood } from "./coder-host/stop.js";
import { harnessOfModel, switchedAgent } from "./coder-host/switch.js";
import { queuedTurnRepublished } from "./coder-host/turn-delivery.js";
import {
  discardedOrLogged,
  hostVmsDeletedAfterResponse,
  hostVmsDeletedOrLogged,
} from "./device-discard.js";
import { archivedInBackground, type SandboxDeleteReach } from "./session-sandboxes.js";

const RUN_FINISHED_REASON = "Automation run finished";

export interface AgentChanges {
  readonly title?: string | undefined;
  readonly pinned?: boolean | undefined;
  readonly position?: string | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly personalName?: string | null | undefined;
  readonly face?: ManagerFace | undefined;
  readonly background?: ManagerBackground | null | undefined;
  readonly instructions?: string | undefined;
  readonly credentialSource?: AgentCredentialSource | undefined;
}

class AgentChangeLost extends Data.TaggedError("AgentChangeLost") {}

export class ChoiceOffHarness extends Data.TaggedError("ChoiceOffHarness") {}

export class ChoiceRefused extends Data.TaggedError("ChoiceRefused")<{
  readonly runtime: AgentRuntime | undefined;
  readonly refusal: RuntimeChoiceRefusal;
}> {}

export const CHOICE_ROUTE = {
  PICK: "pick",
  SWITCH: "switch",
} as const;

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

const writtenChanges = (
  db: MemberDatabase,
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
        const { instructions, credentialSource, personalName, background } = changes;
        let last: AgentCommitted = { agent };

        if (choice !== undefined) {
          yield* choiceStandsOnHarness(agent, choice);
          last = yield* kept(yield* updateAgentChoiceCommitted(db, agent.id, choice));
        }

        if (title !== undefined) {
          last = yield* kept(
            yield* renameAgentCommitted(db, agent.id, title.length === 0 ? null : title),
          );
        }

        if (pinned !== undefined) {
          last = yield* kept(yield* pinAgentCommitted(db, agent.id, pinned, position));
        }

        if (disabledServers !== undefined) {
          last = yield* kept(yield* updateAgentServersCommitted(db, agent.id, disabledServers));
        }

        if (permissionMode !== undefined) {
          last = yield* kept(
            yield* updateAgentPermissionModeCommitted(db, agent.id, permissionMode),
          );
        }

        if (personalName !== undefined) {
          last = yield* kept(
            yield* updateManagerPersonalNameCommitted({ db, agentId: agent.id, personalName }),
          );
        }

        if (face !== undefined) {
          last = yield* kept(yield* updateManagerFaceCommitted(db, agent.id, face));
        }

        if (background !== undefined) {
          last = yield* kept(
            yield* updateManagerBackgroundCommitted({ db, agentId: agent.id, background }),
          );
        }

        if (instructions !== undefined) {
          const stored =
            instructions.length === 0 ? (isChiefOfStaff(agent) ? "" : null) : instructions;

          last = yield* kept(yield* updateManagerInstructionsCommitted(db, agent.id, stored));
        }

        if (credentialSource !== undefined) {
          last = yield* kept(
            yield* updateManagerCredentialSourceCommitted({
              db,
              agentId: agent.id,
              credentialSource,
            }),
          );
        }

        yield* writeReceiptKept;

        return last;
      }),
    ),
  );

function shownOnLiveActivities(changes: AgentChanges, choice?: ModelChoice): boolean {
  return choice !== undefined || changes.title !== undefined || changes.face !== undefined;
}

const liveActivitiesShowingRefreshed = (agent: Agent) =>
  Effect.andThen(
    refreshAgentLiveActivitiesAfterResponse(agent),
    agent.kind === AGENT_KIND.MANAGER
      ? refreshManagedLiveActivitiesAfterResponse(agent.id)
      : Effect.void,
  );

const changesOrGone = (
  db: MemberDatabase,
  agent: Agent,
  changes: AgentChanges,
  choice?: ModelChoice,
) =>
  writtenChanges(db, agent, changes, choice).pipe(
    Effect.map(Option.some),
    Effect.catchTag("AgentChangeLost", () => Effect.succeed(Option.none<AgentCommitted>())),
    Effect.tap((written) =>
      Option.isSome(written) && shownOnLiveActivities(changes, choice)
        ? liveActivitiesShowingRefreshed(agent)
        : Effect.void,
    ),
  );

export const changedAgent = (db: MemberDatabase, agent: Agent, changes: AgentChanges) =>
  Effect.tap(changesOrGone(db, agent, changes), (changed) =>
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
    runtimeChoiceRefusal(to, choice) === undefined;

  if (switching) return { kind: CHOICE_ROUTE.SWITCH, runtime: to };

  return yield* new ChoiceRefused({ runtime: route?.runtime, refusal });
});

const pickedChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agent: Agent,
  choice: ModelChoice,
  changes: AgentChanges,
) {
  const written = yield* changesOrGone(db, agent, changes, choice);

  if (Option.isNone(written)) return written;
  yield* runnerChoiceApplied(written.value.agent);

  for (const changed of settingsMoved(agent, choice)) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_SETTINGS_CHANGE,
      { userId: db.userId, workspaceId: agent.organizationId },
      { changed },
    );
  }

  return written;
});

export const agentChoiceWritten = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agent: Agent,
  choice: ModelChoice,
  changes: AgentChanges = {},
) {
  const route = yield* choiceRouteOf(agent, choice);

  if (route.kind === CHOICE_ROUTE.PICK) {
    return yield* pickedChoice(db, agent, choice, changes);
  }

  const switched = yield* switchedAgent(db.userId, agent, choice, resumedWithQueue(agent));

  const { model, effort, contextWindow } = switched;

  return Option.map(yield* changedAgent(db, switched, changes), (written) => ({
    ...written,
    agent: { ...written.agent, model, effort, contextWindow },
  }));
});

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
  db: MemberDatabase,
  agent: Agent,
  archived: boolean,
  archivedBy: StoredArchive,
) {
  if (archived && isChiefOfStaff(agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (archived) yield* stoppedForGood(writer, db.userId, agent);

  const written: Option.Option<AgentArchiveCommitted> = yield* hostedStoreOrUnavailable(
    archiveAgentCommitted(db, agent.id, archived, archivedBy),
  );

  if (!archived || Option.isNone(written)) return written;
  yield* archivedInBackground(reach, [agent]);
  yield* reach.keepAwake(hostVmsDeletedOrLogged(agent));
  yield* refreshAgentThreadsAfterResponse([agent.id]);

  if (written.value.archivedNow) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_ARCHIVE,
      { userId: db.userId, workspaceId: agent.organizationId },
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
) =>
  archived.length > 0
    ? Effect.andThen(
        archivedInBackground(reach, archived),
        reach.keepAwake(Effect.forEach(archived, hostVmsDeletedOrLogged, { discard: true })),
      )
    : Effect.void;

export const archivedWithDoneTask = (userId: string, taskId: string, agentId: string) =>
  Effect.flatMap(
    Effect.flatMap(memberDb(userId), (db) =>
      archiveAgentOfDoneTask(db, taskId, agentId, idleStandingAgents),
    ),
    (archived) =>
      Effect.andThen(
        Effect.forEach(archived, discardedOrLogged, { discard: true }),
        Effect.andThen(
          hostVmsDeletedAfterResponse(archived),
          refreshAgentThreadsAfterResponse(archived.map(({ id }) => id)),
        ),
      ),
  );

export const archivedUnmovedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "id" | "userId">,
  seenSeq: number,
) {
  const archivedBy = {
    by: AGENT_ARCHIVER.APP,
    userId: agent.userId,
    reason: RUN_FINISHED_REASON,
  } as const;

  const archived = yield* archiveUnmovedAgent(agent.userId, agent.id, seenSeq, archivedBy);

  if (archived) yield* refreshAgentThreadsAfterResponse([agent.id]);
  const discarded = archived ? yield* discardedOrLogged(agent) : true;

  return { archived, discarded };
});
