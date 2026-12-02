/**
 * agent-change.ts -- an agent changed or archived, as the one operation the app's menu, `update_agent`, `archive_agent`, and the command line all run.
 *
 * The app's `agents.change` names one change a call and `update_agent` may
 * name several, so a change is a partial (`AgentChanges`) written in one
 * transaction, either every change standing or none. A model and effort
 * moved are handed to a native runner that runs at once and counted for each
 * of the two that moved; a permission mode is read by the agent's next
 * launch, so it reaches the agent from its next turn. An archive stops a
 * turn still running first, as a Stop does, then stamps the agent and lets
 * its device go once the archive stands, its cloud
 * sandbox left to its release once unused (`session-sandboxes.ts`), and is
 * counted where it archived an agent standing unarchived; bringing one back
 * clears whichever archive stands.
 *
 * Every other archive writes through here too, each deciding which agents
 * it puts away and why: a task moved to Done or Canceled archives its idle agents, and
 * the running ones a member confirmed stopping, in the task's own transaction (`doneTaskArchive`), and they are let go of
 * once it commits (`archivedWithTaskLetGo`); a turn ending on a task a
 * member or an agent moved to Done or Canceled archives its agent with it
 * (`archivedWithDoneTask`); and "Mark finished runs Done", which a Slack agent
 * is put away by too, archives an agent that finished well and stands as it
 * was read (`archivedUnmovedAgent`), recorded as the app's with why, since
 * no member asked for it. The last two let an agent go on its device alone,
 * leaving its sandbox be.
 */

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
import { runtimeChoiceRefusal } from "@repo/features/agent-runtime-models";
import { AGENT_ARCHIVER } from "@repo/features/agent-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelChoice } from "@repo/features/models-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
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
import { discardedOrLogged } from "./device-discard.js";
import { archivedInBackground, type SandboxDeleteReach } from "./session-sandboxes.js";

/** Why the app archived an agent on its own, as its banner says beneath who archived it. */
export const AUTOMATIC_ARCHIVE_REASON = {
  RUN_FINISHED: "Automation run finished",
} as const;

export type AutomaticArchiveReason =
  (typeof AUTOMATIC_ARCHIVE_REASON)[keyof typeof AUTOMATIC_ARCHIVE_REASON];

/** The changes asked of an agent, each already read, and a choice already the catalog's; any left out stands. */
export interface AgentChanges {
  /** Its title, cleared where empty, so its tab falls back to the model's name. */
  readonly title?: string | undefined;
  readonly choice?: ModelChoice | undefined;
  /** Whether the asking member keeps it pinned, and where among their pins. */
  readonly pinned?: boolean | undefined;
  readonly position?: string | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  /** How its tool calls are answered from its next turn, already held to what its harness takes. */
  readonly permissionMode?: AgentPermissionMode | undefined;
  /** A Manager's face, as a member picked it; a coder wears none, so asking one of it finds no row. */
  readonly face?: ManagerFace | undefined;
  /** A Manager's instructions written whole, cleared where empty; a coder keeps none, so asking one of them finds no row. */
  readonly instructions?: string | undefined;
}

/** A change that found no row to write: the agent left the account's reach as it was changed, which takes every change back. */
class AgentChangeLost extends Data.TaggedError("AgentChangeLost") {}

/**
 * A choice the harness the agent's conversation runs on, read under its
 * lock, does not run: a switch to another provider's harness landed after
 * the caller read the harness it judged the choice by, which takes every
 * change back, so the agent's model never names one its harness cannot run.
 */
export class ChoiceOffHarness extends Data.TaggedError("ChoiceOffHarness") {}

/**
 * The choice judged again against the harness the agent's conversation runs
 * on, read under the conversation's lock, which a switch takes before it
 * moves the harness and the model together (`switch.ts`), so none lands
 * between this read and the choice's write in the same transaction; and a
 * switch still waiting let go, as a pick of the harness it runs on lets it
 * go. Fails where the harness no longer runs the choice.
 */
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

/** The settings a choice moved, each counted once. */
function settingsMoved(agent: Agent, choice: ModelChoice) {
  return [
    ...(choice.model === agent.model ? [] : [SERVER_AGENT_SETTING.MODEL]),
    ...(choice.effort === agent.effort ? [] : [SERVER_AGENT_SETTING.EFFORT]),
  ];
}

/** Every change asked written in one transaction: the agent as the last write left it, the agent as it stood where none was asked. */
const writtenChanges = (userId: string, agent: Agent, changes: AgentChanges) =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const kept = (changed: Option.Option<AgentCommitted>) =>
          Option.isSome(changed)
            ? Effect.succeed(changed.value)
            : Effect.fail(new AgentChangeLost());

        const { title, choice, pinned, position, disabledServers, permissionMode, face } = changes;
        const { instructions } = changes;
        let last: AgentCommitted = { agent };

        // Note that the conversation is locked before the agent's row is written, in the order a switch takes them.
        if (choice !== undefined) yield* choiceStandsOnHarness(agent, choice);

        if (title !== undefined) {
          last = yield* kept(
            yield* renameAgentCommitted(userId, agent.id, title.length === 0 ? null : title),
          );
        }

        if (choice !== undefined) {
          last = yield* kept(yield* updateAgentChoiceCommitted(userId, agent.id, choice));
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

/**
 * The agent changed for what follows, every change asked or none, answered
 * as it then stands with the transaction it was written in; nothing where
 * the agent left the account's reach, and `ChoiceOffHarness` where a choice
 * asked is one its harness no longer runs. A choice moved is handed to a
 * native runner that runs now, and lets go of a switch that waited.
 */
export const changedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  changes: AgentChanges,
) {
  const written = yield* writtenChanges(userId, agent, changes).pipe(
    Effect.map(Option.some),
    Effect.catchTag("AgentChangeLost", () => Effect.succeed(Option.none<AgentCommitted>())),
  );

  const { choice } = changes;

  if (choice === undefined || Option.isNone(written)) return written;
  yield* runnerChoiceApplied(written.value.agent);

  // Counted for each of the two the change moved, under the member; a window alone counts none.
  for (const changed of settingsMoved(agent, choice)) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_SETTINGS_CHANGE,
      { userId, workspaceId: agent.organizationId },
      { changed },
    );
  }

  return written;
});

/** A change as the app's routes answer it: a choice its harness no longer runs refused as invalid, so the client takes it back, and a store failure as unavailable. */
export function hostedChange<A, R>(
  change: Effect.Effect<A, StoreFailure | ChoiceOffHarness, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return Effect.flatMap(Effect.result(change), (result) => {
    if (Result.isSuccess(result)) return Effect.succeed(result.success);

    return result.failure instanceof ChoiceOffHarness
      ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
      : hostedStoreOrUnavailable(Effect.fail(result.failure));
  });
}

/**
 * The agent archived by who the stamp names, or brought back. An archived
 * agent works on unseen, so a turn still running is stopped before the
 * stamp, refused where none can be stopped yet (`stoppedForGood`); once the
 * archive stands its sandbox is left standing until it goes unused long
 * enough to be released (`session-sandboxes.ts`), and a local agent is let
 * go of on its device. A member's Chief of Staff is never archived, refused
 * as invalid (`isChiefOfStaff`).
 * Nothing where the agent left the account's reach.
 */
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

  // Counted only where this write archived an agent standing unarchived, under the member it archived for.
  if (written.value.archivedNow) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_ARCHIVE,
      { userId, workspaceId: agent.organizationId },
      { agent_kind: agent.kind },
    );
  }

  return written;
});

/**
 * How a task's move to Done or Canceled archives its agents with it, as
 * `archivedBy`, in the task's own transaction (`updateTaskCommitted`): those
 * a Stop reads idle, and those the member's confirm already stopped
 * (`stopped`), archived at once as an archive by hand archives an agent it
 * stopped, rather than once their turns end.
 */
export const doneTaskArchive = (archivedBy: StoredArchive, stopped: ReadonlySet<string>) =>
  ({
    archivedBy,
    idle: (agents) =>
      Effect.map(idleStandingAgents(agents), (idle) =>
        stopped.size === 0 ? idle : new Set([...idle, ...stopped]),
      ),
  }) satisfies TaskDoneArchive<DatabaseServices>;

/** The agents a task's Done or Canceled archived with it let go of once it commits, as an archive by hand lets one go: a local one discarded on its device. */
export const archivedWithTaskLetGo = (
  reach: SandboxDeleteReach,
  archived: readonly TaskArchivedAgent[],
) => (archived.length > 0 ? archivedInBackground(reach, archived) : Effect.void);

/**
 * The agent archived with its task where a member or an agent moved the
 * task to Done or Canceled while it worked and it now reads idle, as whoever
 * moved it (`archiveAgentOfDoneTask`), then let go of on its device; what a
 * turn's end asks of an agent its task's Done or Canceled left at work.
 */
export const archivedWithDoneTask = (userId: string, taskId: string, agentId: string) =>
  Effect.flatMap(archiveAgentOfDoneTask(userId, taskId, agentId, idleStandingAgents), (archived) =>
    Effect.forEach(archived, discardedOrLogged, { discard: true }),
  );

/**
 * The agent archived by the app for its starter, for `reason`, where it
 * stands unarchived and its lines have run no further than `seenSeq`, with
 * nothing open (`archiveUnmovedAgent`), then let go of on its device:
 * whether it was archived, and whether nothing failed letting it go, true
 * where nothing was asked. Note that the app's archiver is reused rather
 * than a new one, because a build from before it rejects an archiver it
 * does not know.
 */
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
