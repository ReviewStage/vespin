import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { agentBootsOf, pauseQueueForStop } from "@repo/database/models/agent-boot-store";
import {
  type Agent,
  type AgentLatestTurn,
  type AgentStartedFromIt,
  continuationsOf,
  latestTurnsOfReached,
  nativeRuntimesOfReached,
  openSandboxesOfReached,
  RUNNING_TURN_STATUSES,
} from "@repo/database/models/agent-store";
import { cancelAgentWakeup } from "@repo/database/models/agent-wakeups";
import { devicesNamed } from "@repo/database/models/device-store";
import { settleAgentMachineCommands } from "@repo/database/models/machine-command-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import type { TaskStandingAgent } from "@repo/database/models/task-store";
import { turnUnstarted } from "@repo/database/models/turn-standing";
import { workspaceSandboxVcpusOf } from "@repo/database/models/workspace-sandbox-size-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, DateTime, Effect, Exit, Result } from "effect";
import type { HttpClient } from "effect/http";
import { TURN_FAILURE } from "../../core.js";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../sandbox-home.js";
import { type AgentSessions, SESSION_CANCEL_OUTCOME } from "../sessions/agent-sessions.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { failedCallRefusal, routedSessions, sessionsRouter } from "./runtime-sessions.js";
import {
  type AgentTurnStanding,
  agentSummary,
  statusOfStanding,
  summaryAccounts,
  summaryDevices,
} from "./status.js";
import { pendingChoiceOf } from "./switch-pending.js";

export const standingsReached = /* @__PURE__ */ Effect.fnUntraced(function* (
  conversationIds: readonly string[],
  booting: readonly {
    readonly id: string;
    readonly conversationId: string;
    readonly organizationId?: string;
  }[] = [],
): Effect.fn.Return<(conversationId: string) => AgentTurnStanding, StoreFailure, DatabaseServices> {
  const turns = yield* latestTurnsOfReached(conversationIds);
  const runtimes = yield* nativeRuntimesOfReached(conversationIds);
  const sandboxes = yield* openSandboxesOfReached(conversationIds);
  const boots = yield* agentBootsOf(booting.map((agent) => agent.id));

  const vcpusOfWorkspace = yield* workspaceSandboxVcpusOf(
    booting.flatMap((agent) => agent.organizationId ?? []),
    UNCHOSEN_SANDBOX_VCPUS,
  );

  const vcpusOf = new Map(
    booting.flatMap((agent) =>
      agent.organizationId === undefined
        ? []
        : [[agent.conversationId, vcpusOfWorkspace(agent.organizationId)] as const],
    ),
  );

  const bootOf = new Map(
    booting.flatMap((agent) => {
      const boot = boots.get(agent.id);

      return boot === undefined ? [] : [[agent.conversationId, boot.phase] as const];
    }),
  );

  return (conversationId) => ({
    turn: turns.get(conversationId),
    runtime: runtimes.get(conversationId)?.runtime,
    pending: pendingChoiceOf(runtimes.get(conversationId)?.pendingSwitch),
    sandboxOpen: sandboxes.has(conversationId),
    boot: bootOf.get(conversationId),
    sandboxVcpus: vcpusOf.get(conversationId),
  });
});

export const standingsOf = (
  conversationIds: readonly string[],
  booting: Parameters<typeof standingsReached>[1] = [],
) => hostedStoreOrUnavailable(standingsReached(conversationIds, booting));

export const continuedByOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agentIds: readonly string[],
): Effect.fn.Return<
  (agentId: string) => readonly AgentStartedFromIt[],
  HostedRefusal,
  DatabaseServices
> {
  const continued = yield* hostedStoreOrUnavailable(continuationsOf(db, agentIds));

  return (agentId) => continued.get(agentId) ?? [];
});

export const summaryOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agent: Agent,
): Effect.fn.Return<AgentSummary, HostedRefusal, DatabaseServices> {
  const standing = yield* standingsOf([agent.conversationId], [agent]);
  const names = yield* hostedStoreOrUnavailable(readAccountNames(summaryAccounts(agent)));
  const continuedBy = yield* continuedByOf(db, [agent.id]);
  const macs = yield* hostedStoreOrUnavailable(devicesNamed(summaryDevices([agent])));

  return agentSummary(
    agent,
    standing(agent.conversationId),
    yield* Clock.currentTimeMillis,
    names,
    continuedBy(agent.id),
    macs,
  );
});

export const statusOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
): Effect.fn.Return<AgentSummary["status"], HostedRefusal, DatabaseServices> {
  const standing = (yield* standingsOf([agent.conversationId], [agent]))(agent.conversationId);

  return statusOfStanding(agent, standing, yield* Clock.currentTimeMillis);
});

function stoppable(turn: AgentLatestTurn | undefined): turn is AgentLatestTurn {
  return (
    turn !== undefined &&
    RUNNING_TURN_STATUSES.has(turn.status) &&
    (turn.runtimeTurnId !== null || turnUnstarted(turn)) &&
    turn.cancelRequestedAt === null
  );
}

const AGENT_STOPPED = {
  refused: "The agent was stopped, and this call with it. It may have partly run.",
};

export interface TurnStop {
  readonly key?: string;
  readonly by?: string;
}

export const stoppedTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
  stop: TurnStop = {},
): Effect.fn.Return<
  boolean,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  return yield* canceledTurn(routedSessions(account), writer, agent, stop);
});

export const stoppedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
  stop: TurnStop = {},
): Effect.fn.Return<
  boolean,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const stopped = yield* stoppedTurn(writer, account, agent, stop);

  if (stopped) {
    yield* recordServerEvent(
      SERVER_EVENT.AGENT_STOP,
      { userId: account, workspaceId: agent.organizationId },
      { agent_kind: agent.kind },
    );
  }

  return stopped;
});

export const canceledTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessionsOf: Effect.Effect<
    Pick<AgentSessions, "cancel">,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  writer: Effect.Effect<StoreWriter>,
  agent: Agent,
  { key, by }: TurnStop = {},
): Effect.fn.Return<
  boolean,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  yield* hostedStoreOrUnavailable(cancelAgentWakeup(agent.id));
  const starting = (yield* statusOf(agent)) === AGENT_STATUS.STARTING;

  const bootEnded = yield* hostedStoreOrUnavailable(
    pauseQueueForStop(agent.id, yield* DateTime.nowAsDate, starting),
  );

  yield* reconciledBeforeWrite(agent);
  const turn = (yield* standingsOf([agent.conversationId]))(agent.conversationId).turn;

  if (turn === undefined) return bootEnded;

  if (!stoppable(turn)) return false;
  const { runtimeTurnId } = turn;

  if (runtimeTurnId === null) return yield* unhandedCanceled(writer, agent, turn.id, { key, by });
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return false;
  const agentSessions = yield* agentSessionsOf;

  const canceled = yield* agentSessions.cancel(sessionId, runtimeTurnId);

  if (canceled.outcome === SESSION_CANCEL_OUTCOME.FAILED) {
    return yield* Effect.fail(failedCallRefusal(canceled));
  }

  const accepted = canceled.outcome === SESSION_CANCEL_OUTCOME.ACCEPTED;
  const at = yield* DateTime.nowAsDate;

  const stamped = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) =>
      write.requestTurnCancel(target, {
        turnId: turn.id,
        at,
        ...(key === undefined || !accepted ? undefined : { key }),
        ...(by === undefined ? undefined : { by }),
      }),
    ),
  );

  if (Result.isFailure(stamped)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* hostedStoreOrUnavailable(settleAgentMachineCommands(agent, AGENT_STOPPED));

  return accepted;
});

const unhandedCanceled = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  agent: Agent,
  turnId: string,
  { key, by }: { readonly key: string | undefined; readonly by: string | undefined },
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const at = yield* DateTime.nowAsDate;

  const stamped = yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) =>
      write.requestTurnCancel(target, {
        turnId,
        at,
        ...(key === undefined ? undefined : { key }),
        ...(by === undefined ? undefined : { by }),
      }),
    ),
  );

  if (Result.isFailure(stamped)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* hostedStoreOrUnavailable(
    Effect.flatMap(writer, (write) =>
      settleRunnerLostTurns(
        write,
        agent.conversationId,
        at.getTime(),
        TURN_FAILURE.RUNNER_LOST,
        undefined,
        new Set([turnId]),
      ),
    ),
  );

  return true;
});

export const stoppedForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  yield* stoppedTurn(writer, account, agent);
  yield* endedOrNotReady(agent);
});

const endedOrNotReady = /* @__PURE__ */ Effect.fnUntraced(function* (agent: Agent) {
  const status = yield* statusOf(agent);

  if (agentAtWork(status)) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }
});

const AGENT_STOP_CONCURRENCY = 3;

export const everyStoppedForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agents: readonly Agent[],
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  yield* everySettled(agents, (agent) => stoppedForGood(writer, account, agent));
});

export const everyTurnStoppedByStarter = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  agents: readonly Agent[],
): Effect.fn.Return<void, never, DatabaseServices | HttpClient.HttpClient | SandboxRegistry> {
  const sessionsOf = yield* sessionsRouter;

  const standing = yield* standingsOf(agents.map((agent) => agent.conversationId)).pipe(
    Effect.catch((refusal) =>
      Effect.as(
        Effect.logWarning(`a deleted workspace's agents' turns were not read: ${refusal.error}`),
        undefined,
      ),
    ),
  );

  if (standing === undefined) return;
  const running = agents.filter((agent) => stoppable(standing(agent.conversationId).turn));
  yield* everySettled(running, (agent) =>
    canceledTurn(Effect.succeed(sessionsOf(agent.userId)), writer, agent).pipe(
      Effect.asVoid,
      Effect.catch((refusal) =>
        Effect.logWarning(`a deleted workspace's agent was not stopped: ${refusal.error}`),
      ),
    ),
  );
});

function everySettled<E, R>(
  agents: readonly Agent[],
  stop: (agent: Agent) => Effect.Effect<void, E, R>,
): Effect.Effect<void, E, R> {
  return Effect.gen(function* () {
    const stops = yield* Effect.forEach(agents, (agent) => Effect.exit(stop(agent)), {
      concurrency: AGENT_STOP_CONCURRENCY,
    });

    const refused = stops.find(Exit.isFailure);

    if (refused !== undefined) return yield* refused;
  });
}

export const everyStopsForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  agents: readonly Agent[],
) {
  const ready = yield* Effect.forEach(agents, stopsForGood, {
    concurrency: AGENT_STOP_CONCURRENCY,
  });

  return !ready.includes(false);
});

const stopsForGood = /* @__PURE__ */ Effect.fnUntraced(function* (agent: Agent) {
  const standing = (yield* standingsOf([agent.conversationId], [agent]))(agent.conversationId);
  const status = statusOfStanding(agent, standing, yield* Clock.currentTimeMillis);

  if (status === AGENT_STATUS.STARTING) return standing.boot !== BOOT_PHASE.HANDING_OFF;

  return status !== AGENT_STATUS.RUNNING || stoppable(standing.turn);
});

const standingTurns = /* @__PURE__ */ Effect.fnUntraced(function* (
  agents: readonly TaskStandingAgent[],
) {
  const conversationIds = agents.map(({ conversationId }) => conversationId);
  const turns = yield* latestTurnsOfReached(conversationIds);
  const boots = yield* agentBootsOf(agents.map(({ id }) => id));
  const now = yield* Clock.currentTimeMillis;

  return agents.map((agent) => {
    const turn = turns.get(agent.conversationId);

    const status = statusOfStanding(agent, { turn, boot: boots.get(agent.id)?.phase }, now);

    return { agent, turn, status };
  });
});

export const standsStopped = (agents: readonly TaskStandingAgent[]) =>
  Effect.map(standingTurns(agents), (read) => read.every(({ status }) => !agentAtWork(status)));

export const idleStandingAgents = (agents: readonly TaskStandingAgent[]) =>
  Effect.map(
    standingTurns(agents),
    (read): ReadonlySet<string> =>
      new Set(
        read
          .filter(
            ({ turn, status }) =>
              !agentAtWork(status) &&
              (turn === undefined || !RUNNING_TURN_STATUSES.has(turn.status)),
          )
          .map(({ agent }) => agent.id),
      ),
  );
