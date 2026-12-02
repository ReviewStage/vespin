import type { DatabaseServices } from "@repo/database/core/query";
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
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import type { TaskStandingAgent } from "@repo/database/models/task-store";
import { workspaceSandboxVcpusOf } from "@repo/database/models/workspace-sandbox-size-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { AGENT_STATUS, type AgentStatus, type AgentSummary } from "@repo/features/agent-wire";
import type { Sandbox } from "@repo/sandbox";
import { Clock, DateTime, Effect, Exit, Result } from "effect";
import type { HttpClient } from "effect/http";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { admitsPlanWriter } from "../agent-reach.js";
import {
  type AgentSessions,
  describeUnreachable,
  SESSION_CANCEL_OUTCOME,
} from "../sessions/agent-sessions.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { failedCallRefusal, routedSessions, sessionsRouter } from "./runtime-sessions.js";
import {
  type AgentTurnStanding,
  agentStatusOf,
  agentSummary,
  startedBlank,
  summaryAccounts,
  summaryDevices,
} from "./status.js";
import { pendingChoiceOf } from "./switch-pending.js";

/**
 * stop.ts -- the one Stop: the harness's cancel of a coding agent's turn under way, then the row's stamp.
 *
 * A Stop pressed on the agent, its archive, and the archive or the delete of
 * the task it works on all stop it here, reaching the agent's sessions for
 * the account the request resolved to (`routedSessions`); a continue of the agent stops it here too,
 * over the sessions its Start reached (`start.ts`), and an agent's `stop_agent`
 * stops one as the deployment acting for the member the caller acts for
 * (`../agent-tools.ts`). The cancel names the turn the row was
 * written for, so a turn that ended meanwhile is not followed by a newer
 * one stopped in its place, and a harness that refuses leaves the row as it
 * stood and the caller unavailable. An agent stopped for good, as an
 * archive or a delete wants it, must also have no turn coming that no
 * Stop could name yet: a session still coming up, or a turn queued for a
 * line no runner took yet, is refused as not ready until a runner takes that
 * turn or it has ended. Every agent here was read through the caller's membership of its
 * task's workspace, so a member stops a teammate's agent on the agent's own
 * conversation, whichever of them started it.
 */

/**
 * Where each of the agents' conversations named stands now, read by id since
 * the agents passed the task's gate: its newest turn, and whether its sandbox
 * stands open; and of the agents `booting` names, where its first launch
 * stands and, for one that names its workspace, the vCPUs its sandbox opens
 * with.
 */
export const standingsOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  conversationIds: readonly string[],
  booting: readonly {
    readonly id: string;
    readonly conversationId: string;
    readonly organizationId?: string;
  }[] = [],
): Effect.fn.Return<
  (conversationId: string) => AgentTurnStanding,
  HostedRefusal,
  DatabaseServices
> {
  const turns = yield* hostedStoreOrUnavailable(latestTurnsOfReached(conversationIds));
  const runtimes = yield* hostedStoreOrUnavailable(nativeRuntimesOfReached(conversationIds));
  const sandboxes = yield* hostedStoreOrUnavailable(openSandboxesOfReached(conversationIds));
  const boots = yield* hostedStoreOrUnavailable(agentBootsOf(booting.map((agent) => agent.id)));

  const vcpusOfWorkspace = yield* hostedStoreOrUnavailable(
    workspaceSandboxVcpusOf(booting.flatMap((agent) => agent.organizationId ?? [])),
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

/** The agents started from each of the agents named, as the account reads them, by the id of the agent each was started from. */
export const continuedByOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentIds: readonly string[],
): Effect.fn.Return<
  (agentId: string) => readonly AgentStartedFromIt[],
  HostedRefusal,
  DatabaseServices
> {
  const continued = yield* hostedStoreOrUnavailable(continuationsOf(userId, agentIds));

  return (agentId) => continued.get(agentId) ?? [];
});

/** The agent's summary as the account reads it, with its status read now. */
export const summaryOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
): Effect.fn.Return<AgentSummary, HostedRefusal, DatabaseServices> {
  const standing = yield* standingsOf([agent.conversationId], [agent]);
  const names = yield* hostedStoreOrUnavailable(readAccountNames(summaryAccounts(agent)));
  const continuedBy = yield* continuedByOf(userId, [agent.id]);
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

/** Where the agent stands now. */
export const statusOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
): Effect.fn.Return<AgentSummary["status"], HostedRefusal, DatabaseServices> {
  const { turn, boot } = (yield* standingsOf([agent.conversationId], [agent]))(
    agent.conversationId,
  );

  return agentStatusOf(turn, {
    createdAt: agent.createdAt,
    now: yield* Clock.currentTimeMillis,
    blank: startedBlank(agent),
    boot,
  });
});

/** Whether the turn is one a Stop has something to stop: still running, with the runtime's id to name, and no Stop on it yet. */
function stoppable(turn: AgentLatestTurn | undefined): turn is AgentLatestTurn & {
  readonly runtimeTurnId: string;
} {
  return (
    turn !== undefined &&
    RUNNING_TURN_STATUSES.has(turn.status) &&
    turn.runtimeTurnId !== null &&
    turn.cancelRequestedAt === null
  );
}

/** What made a Stop, written on the turn's row beside its instant (`TurnCancelRequest`): none of it for a member's Stop. */
export interface TurnStop {
  /** The id of the tool call the Stop is made under, where an agent's `stop_agent` made it. */
  readonly key?: string;
  /** The coding agent whose `stop_agent` or continue makes the Stop; none for the developer's or the app's. */
  readonly by?: string;
}

/** The harness's cancel of the agent's turn under way, for the account the request resolved to, then the row's stamp, and whether the harness took it (`canceledTurn`); nothing where no turn runs that a Stop has to stop. */
export const stoppedTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
  stop: TurnStop = {},
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox> {
  // An agent its starter's plan pays for is stopped by those the plan's policy admits.
  yield* admitsPlanWriter(account, agent);

  return yield* canceledTurn(routedSessions(account), writer, agent, stop);
});

/** A Stop of the agent as every surface makes it, the app's button, `stop_agent`, and the command line alike: `stoppedTurn`, counted under the account where it stopped a turn. */
export const stoppedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
  stop: TurnStop = {},
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox> {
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

/**
 * The harness's cancel of the agent's turn under way, over the sessions given,
 * then the row's stamp, and whether the harness took the cancel; false where no
 * turn runs that a Stop has to stop, a turn already stamped among them, so a
 * second Stop asks the harness nothing. A turn the harness says ended meanwhile
 * is stamped all the same but answered false, since this Stop stopped nothing.
 * A tool call's key is written beside the stamp only where the harness took the cancel, so the
 * call run again finds the turn it stopped, and one that stopped nothing is
 * run again as it first ran.
 */
export const canceledTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessionsOf: Effect.Effect<
    Pick<AgentSessions, "cancel">,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  writer: Effect.Effect<StoreWriter>,
  agent: Agent,
  { key, by }: TurnStop = {},
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox> {
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  // A wakeup the agent booked ends with the Stop, as a stopped harness's own wakeups end with it, whether
  // or not a turn stands to cancel: the agent may have booked it and ended its turn to wait.
  yield* hostedStoreOrUnavailable(cancelAgentWakeup(agent.id));
  // Every Stop, the developer's, a Continue's, another agent's, or a rewind's, pauses what is queued behind the
  // turn, so nothing more goes until Resume. Note that it pauses before the cancel goes out, because the turn's
  // end may land before the harness answers it, and would hand on a queue not yet paused. A first launch handing
  // its queue off ends there, as one still booting ends once its machine is up, rather than lapsing into a failure.
  yield* hostedStoreOrUnavailable(pauseQueueForStop(agent.id, yield* DateTime.nowAsDate));
  // A turn past its deadline has nothing to stop, and is reaped first (`reconcile.ts`).
  yield* reconciledBeforeWrite(agent);
  const turn = (yield* standingsOf([agent.conversationId]))(agent.conversationId).turn;

  if (!stoppable(turn)) return false;
  const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

  if (sessionId === undefined) return false;
  // The cancel names the turn the row was written for, never the session's turn under way, so a
  // turn that ended between the read above and the harness's answer is answered `no_active_turn` and
  // nothing newer is stopped in its place.
  const agentSessions = yield* agentSessionsOf;

  const canceled = yield* agentSessions.cancel(sessionId, turn.runtimeTurnId).pipe(
    Effect.catchTag("SessionUnreachable", (failure) =>
      Effect.as(
        Effect.logWarning(
          `the agent's runtime could not be reached to stop a coding agent: ${describeUnreachable(failure)}`,
        ),
        {
          outcome: SESSION_CANCEL_OUTCOME.FAILED,
          status: HOSTED_HTTP_STATUS.BAD_GATEWAY,
        } as const,
      ),
    ),
  );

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

  return accepted;
});

/**
 * The agent stopped as a Stop stops it, with nothing left to work on out of
 * sight: a session still coming up, or a line awaiting the turn it opens,
 * has no turn a Stop can name yet, so it is refused as not ready until
 * there is one to stop or it has ended.
 */
export const stoppedForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox> {
  yield* stoppedTurn(writer, account, agent);
  yield* endedOrNotReady(agent);
});

/** Refused as not ready where the agent still reads as starting or running once its Stop has gone out. */
const endedOrNotReady = /* @__PURE__ */ Effect.fnUntraced(function* (agent: Agent) {
  const status = yield* statusOf(agent);

  if (status === AGENT_STATUS.STARTING || status === AGENT_STATUS.RUNNING) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }
});

/** How many agents a task's archive or delete reads or stops at once: under the web pool's five connections, so one request leaves room for the rest of its instance. */
const AGENT_STOP_CONCURRENCY = 3;

/** Every agent stopped for good, as `stoppedForGood` stops each, a few at once (`everySettled`). */
export const everyStoppedForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agents: readonly Agent[],
): Effect.fn.Return<void, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox> {
  yield* everySettled(agents, (agent) => stoppedForGood(writer, account, agent));
});

/**
 * Every turn under way among a workspace's agents stopped before the
 * workspace's delete, as each agent's own starter would stop it, a few at
 * once (`everySettled`); an agent with no turn to stop is left as it stands,
 * its queue unpaused, and where the turns cannot be read, none is stopped.
 * Nothing here cannot be undone, so a delete refused after it leaves the
 * workspace's agents as usable as a Stop leaves one: what is lost goes after
 * the delete has committed, where its hooks delete every agent's sandbox
 * (`workspace-deletion.ts`), and a launch still opening its place when the
 * agent goes throws that place away itself (`runner-sessions.ts`). No agent
 * fails the delete: a Stop that fails, a Mac away or a sandbox out of reach,
 * is logged and the rest go on. Note that each is reached through its
 * starter's account (`sessionsRouter`) rather than the owner's, because the
 * owner deletes every agent of the workspace, one on a member's own GitHub
 * it cannot see among them, and that no plan's writers are asked
 * (`admitsPlanWriter`), because the agent goes with the workspace whoever
 * pays for it.
 */
export const everyTurnStoppedByStarter = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  agents: readonly Agent[],
): Effect.fn.Return<void, never, DatabaseServices | HttpClient.HttpClient | Sandbox> {
  const sessionsOf = yield* sessionsRouter;

  // Note that only an agent with a turn to stop is touched, read for all at once, because a Stop
  // pauses the agent's queue first, which a delete refused after it would otherwise leave paused.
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

/**
 * Each agent's Stop, a few at once, the first refusal answered once every
 * one has settled. Note that no Stop is cut off by another's refusal,
 * because one cut off between the harness's cancel and the row's stamp
 * would leave a turn canceled that the row still reads as running.
 */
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

/** Whether `stoppedForGood` would stop every agent rather than refuse one, each read as `stopsForGood` reads it, a few at once. */
export const everyStopsForGood = /* @__PURE__ */ Effect.fnUntraced(function* (
  agents: readonly Agent[],
) {
  const ready = yield* Effect.forEach(agents, stopsForGood, {
    concurrency: AGENT_STOP_CONCURRENCY,
  });

  return !ready.includes(false);
});

/**
 * Whether `stoppedForGood` would stop the agent rather than refuse it, read
 * before any Stop is sent: it is past its start, and a turn still open
 * carries the runtime's id for a Stop to name, as a turn a runner took does,
 * or a Stop already. A caller stopping several agents as one asks this of
 * every one first, so a refusal cancels nobody's work.
 */
const stopsForGood = /* @__PURE__ */ Effect.fnUntraced(function* (agent: Agent) {
  const { turn, boot } = (yield* standingsOf([agent.conversationId], [agent]))(
    agent.conversationId,
  );

  const status = agentStatusOf(turn, {
    createdAt: agent.createdAt,
    now: yield* Clock.currentTimeMillis,
    blank: startedBlank(agent),
    boot,
  });

  if (status === AGENT_STATUS.STARTING) return false;

  return status !== AGENT_STATUS.RUNNING || stoppable(turn);
});

/**
 * The agents as the sidebar reads them, under their conversations' locks as a
 * task's finish and its move to Done hold them (`tasks/task-finish.ts`), each
 * beside its newest turn: a turn queued for its runner reads as running,
 * and a turn whose Stop is on its way to its harness as stopped. Note that the agents
 * are read by one id list, because the transaction holds one connection and a
 * read per agent only adds trips.
 */
const standingTurns = /* @__PURE__ */ Effect.fnUntraced(function* (
  agents: readonly TaskStandingAgent[],
) {
  const conversationIds = agents.map(({ conversationId }) => conversationId);
  const turns = yield* latestTurnsOfReached(conversationIds);
  const boots = yield* agentBootsOf(agents.map(({ id }) => id));
  const now = yield* Clock.currentTimeMillis;

  return agents.map((agent) => {
    const turn = turns.get(agent.conversationId);

    const status = agentStatusOf(turn, {
      createdAt: agent.createdAt,
      now,
      blank: agent.blank,
      boot: boots.get(agent.id)?.phase,
    });

    return { agent, turn, status };
  });
});

/** Whether a status the sidebar reads is neither starting nor running. */
const settledStatus = (status: AgentStatus) =>
  status !== AGENT_STATUS.STARTING && status !== AGENT_STATUS.RUNNING;

/**
 * Whether every agent stands stopped, as `standingTurns` reads each: none
 * starting, nor running, nor holding a turn queued for its runner, a turn whose
 * Stop is on its way to its harness reading as stopped, as `stoppedForGood` reads it.
 */
export const standsStopped = (agents: readonly TaskStandingAgent[]) =>
  Effect.map(standingTurns(agents), (read) => read.every(({ status }) => settledStatus(status)));

/**
 * The ids of the agents idle enough to archive, as `standingTurns` reads
 * each: stopped, and with no turn of theirs still queued or running, a Stop on
 * its way included, as the agent tools' archive reads one, since its runner
 * still holds the folder an archive discards until the turn ends.
 */
export const idleStandingAgents = (agents: readonly TaskStandingAgent[]) =>
  Effect.map(
    standingTurns(agents),
    (read): ReadonlySet<string> =>
      new Set(
        read
          .filter(
            ({ turn, status }) =>
              settledStatus(status) &&
              (turn === undefined || !RUNNING_TURN_STATUSES.has(turn.status)),
          )
          .map(({ agent }) => agent.id),
      ),
  );
