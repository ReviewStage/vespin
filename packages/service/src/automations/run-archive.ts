import type { DatabaseServices } from "@repo/database/core/query";
import { latestTurnsOfReached } from "@repo/database/models/agent-store";
import {
  type ArchivableRunAgent,
  runArchivableAgentsOf,
  settleRunArchive,
} from "@repo/database/models/automation-store";
import { finishRunTask } from "@repo/database/models/task-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { AGENT_STATUS, type AgentStatus } from "@repo/features/agent-wire";
import { causeKind } from "@repo/runtime/effect";
import { Clock, Effect, Option } from "effect";
import {
  AUTOMATIC_ARCHIVE_REASON,
  type AutomaticArchiveReason,
  archivedUnmovedAgent,
} from "../agents/agent-change.js";
import {
  type AgentOfSettledTurn,
  agentOfSettledTurn,
} from "../agents/coder-host/agent-of-settled-turn.js";
import { statusOfStanding } from "../agents/coder-host/status.js";
import { discardedOrLogged } from "../agents/device-discard.js";
import { releasedAtNextSweep } from "../agents/session-sandboxes.js";

const ENDED_UNWELL: ReadonlySet<AgentStatus> = new Set([
  AGENT_STATUS.FAILED,
  AGENT_STATUS.CANCELED,
]);

type FinishedAgentRead = Pick<
  ArchivableRunAgent,
  | "userId"
  | "agentId"
  | "conversationId"
  | "createdAt"
  | "brief"
  | "boot"
  | "archivedAt"
  | "conversationSeq"
>;

interface FinishedAgentArchive<A extends FinishedAgentRead> {
  readonly agent: A;
  readonly status: AgentStatus;
  readonly archived: boolean;
  readonly discarded: boolean;
}

function finishedStatuses(agents: readonly FinishedAgentRead[], now: number) {
  return Effect.gen(function* () {
    const conversations = agents.map((agent) => agent.conversationId);
    const turns = yield* latestTurnsOfReached(conversations);

    return new Map(
      agents.map((agent) => [
        agent.agentId,
        statusOfStanding(
          agent,
          { turn: turns.get(agent.conversationId), boot: agent.boot ?? undefined },
          now,
        ),
      ]),
    );
  });
}

function archiveAsRead<A extends FinishedAgentRead>(
  agents: readonly A[],
  statuses: ReadonlyMap<string, AgentStatus>,
  reason: AutomaticArchiveReason,
  now: number,
) {
  return Effect.forEach(agents, (agent) =>
    Effect.gen(function* () {
      const status = statuses.get(agent.agentId) ?? AGENT_STATUS.RUNNING;
      const finishedWell = agent.archivedAt === null && status === AGENT_STATUS.COMPLETED;
      const read = { id: agent.agentId, userId: agent.userId };

      const written = finishedWell
        ? yield* archivedUnmovedAgent(read, agent.conversationSeq, reason)
        : { archived: false, discarded: true };

      if (written.archived) yield* releasedAtNextSweep(agent.agentId, now);

      const discarded =
        !written.archived && agent.archivedAt !== null
          ? yield* discardedOrLogged(read)
          : written.discarded;

      return { agent, status, ...written, discarded } satisfies FinishedAgentArchive<A>;
    }),
  );
}

const doneWith = (agent: ArchivableRunAgent, status: AgentStatus) =>
  agent.archivedAt !== null || status === AGENT_STATUS.COMPLETED || ENDED_UNWELL.has(status);

const archiveRunAsRead = Effect.fnUntraced(function* (
  run: readonly ArchivableRunAgent[],
  now: number,
) {
  const [first] = run;

  if (first === undefined || run.length !== first.runAgents) return;
  const statuses = yield* finishedStatuses(run, now);

  if (!run.every((agent) => doneWith(agent, statuses.get(agent.agentId) ?? AGENT_STATUS.RUNNING)))
    return;
  const outcomes = yield* archiveAsRead(run, statuses, AUTOMATIC_ARCHIVE_REASON.RUN_FINISHED, now);

  const settled = outcomes.every(
    ({ agent, status, archived, discarded }) =>
      discarded && (archived || agent.archivedAt !== null || ENDED_UNWELL.has(status)),
  );

  if (!settled) return;

  const finishedWell = outcomes.every(
    ({ agent, status, archived }) =>
      !ENDED_UNWELL.has(status) && (archived || agent.archivedAt !== null),
  );

  if (finishedWell && first.runTaskId !== null) yield* finishRunTask(first.userId, first.runTaskId);
  yield* settleRunArchive(first.runId);
});

const archivedRunOf = Effect.fnUntraced(function* (agentId: string) {
  const run = yield* runArchivableAgentsOf(agentId);

  if (run.length === 0) return;
  yield* archiveRunAsRead(run, yield* Clock.currentTimeMillis);
});

const logged = <E>(work: Effect.Effect<void, E, DatabaseServices>) =>
  work.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a finished automation run was not archived", {
        failure: causeKind(cause),
      }),
    ),
  );

export function reconsiderRunArchive(
  agentId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return logged(archivedRunOf(agentId));
}

export function reconsiderRunArchiveAfterTurn(
  turn: SettledAgentTurn,
  agentOfTurn: AgentOfSettledTurn = agentOfSettledTurn(turn),
): Effect.Effect<void, never, DatabaseServices> {
  return logged(
    Effect.flatMap(agentOfTurn, (agent) =>
      Option.isSome(agent) && agent.value.automationRunId !== null
        ? archivedRunOf(agent.value.id)
        : Effect.void,
    ),
  );
}
