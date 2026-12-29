import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { type Agent, deleteAgent, listForks } from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import type { StoreWriter } from "@repo/database/models/writer";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_CHAT, type AgentChatHold, type AgentSummary } from "@repo/features/agent-wire";
import { SANDBOX_STATE, type SandboxState } from "@repo/features/terminal-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { reachedAgentById } from "./agent-reach.js";
import { withPlacedRecordedSandbox, withRecordedSandbox } from "./agent-sandbox-open.js";
import { clearedAgent } from "./coder-host/clear.js";
import { rewoundAgent } from "./coder-host/rewind.js";
import { sandboxLetGo } from "./coder-host/runner-sessions.js";
import { runnerWarmed } from "./coder-host/runtime-sessions.js";
import { startedBlank } from "./coder-host/status.js";
import { everyStoppedForGood, standsStopped, statusOf, summaryOf } from "./coder-host/stop.js";
import { hostVmsDeletedWithAgents } from "./device-discard.js";
import { runsInCloudSandbox } from "./machine/in-sandbox.js";
import { type Retiring, retiredBeforeDelete, retiringReach } from "./retire-sessions.js";
import { recordedSandboxBeat, recordedSandboxBeatReleased } from "./sandbox-use.js";
import { AgentSandbox } from "./terminal/agent-sandbox.js";
import { reachedAgentSession, sandboxOrUpstream } from "./terminal/sandbox-reach.js";

function agentStandsStopped(agent: Agent) {
  return standsStopped([
    {
      id: agent.id,
      conversationId: agent.conversationId,
      createdAt: agent.createdAt,
      blank: startedBlank(agent),
    },
  ]);
}

const deletableAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
) {
  const reached = yield* reachedAgentById(db, id);

  if (isChiefOfStaff(reached.agent)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return reached;
});

export const deletedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<
  { readonly deleted: true; readonly txid: string },
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const { userId, agent } = yield* deletableAgentById(db, id);
  const retiring = yield* retiringReach(userId);
  const forks = yield* hostedStoreOrUnavailable(listForks(db, agent));
  yield* everyStoppedForGood(writer, userId, [agent, ...forks]);

  return yield* deletedStopped(db, agent, retiring);
});

export const deletedStoppedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<
  { readonly deleted: true; readonly txid: string },
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const { userId, agent } = yield* deletableAgentById(db, id);
  const retiring = yield* retiringReach(userId);

  return yield* deletedStopped(db, agent, retiring);
});

const deletedStopped = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agent: Agent,
  retiring: Retiring,
): Effect.fn.Return<
  { readonly deleted: true; readonly txid: string },
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const deleted = yield* hostedStoreOrUnavailable(
    deleteAgent(db, agent.id, {
      standsStopped: agentStandsStopped,
      beforeDelete: retiredBeforeDelete(retiring),
    }).pipe(Effect.catchTag("TaskAgentUnstopped", () => Effect.succeed(undefined))),
  );

  if (deleted === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  if (Option.isNone(deleted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* hostVmsDeletedWithAgents(deleted.value.agents);

  return { deleted: true as const, txid: deleted.value.txid };
});

export const clearedAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<AgentSummary, HostedRefusal, DatabaseServices> {
  const { agent } = yield* reachedAgentById(db, id);
  yield* clearedAgent(writer, agent);

  return yield* summaryOf(db, agent);
});

export const rewoundAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  messageId: string,
  restoreFiles = false,
): Effect.fn.Return<
  AgentSummary,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry | AgentSandbox
> {
  const { userId, agent } = yield* reachedAgentById(db, id);
  yield* rewoundAgent(userId, agent, messageId, restoreFiles);

  return yield* summaryOf(db, agent);
});

export const rewoundStoppedAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  messageId: string,
): Effect.fn.Return<
  AgentSummary,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry | AgentSandbox
> {
  const { userId, agent } = yield* reachedAgentById(db, id);
  const status = yield* statusOf(agent);

  if (agentAtWork(status)) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  yield* rewoundAgent(userId, agent, messageId);

  return yield* summaryOf(db, agent);
});

export const warmedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
  hold?: AgentChatHold,
): Effect.fn.Return<
  void,
  HostedRefusal,
  DatabaseServices | SandboxRegistry | HttpClient.HttpClient
> {
  const { agent } = yield* reachedAgentById(db, id);

  if (hold?.chat === AGENT_CHAT.HIDDEN) {
    const [session] = yield* hostedStoreOrUnavailable(
      standingSessionsOf(agent.userId, [agent.conversationId]),
    );

    if (session === undefined) return;
    const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: hold.holder };
    yield* withRecordedSandbox(session.sessionId, (sandboxName) =>
      recordedSandboxBeatReleased(sandboxName, beat),
    );

    return yield* sandboxLetGo(session.sessionId);
  }

  if (agent.archivedAt !== null) return;

  if (hold === undefined) return yield* runnerWarmed(agent);

  if (runsInCloudSandbox(agent)) return;
  const { sessionId } = yield* reachedAgentSession(db, id);
  const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: hold.holder };

  if (sessionId === undefined) {
    yield* Effect.logInfo("a chat beat found no session for its agent");
  } else {
    const beaten = yield* withPlacedRecordedSandbox(sessionId, (sandboxName) =>
      Effect.as(recordedSandboxBeat(sandboxName, beat), true),
    );

    if (beaten === undefined) {
      yield* Effect.logInfo("a chat beat found no recorded sandbox for its session");
    }
  }

  yield* runnerWarmed(agent);
});

export const resumedAgentSandbox = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<SandboxState, HostedRefusal, DatabaseServices | AgentSandbox> {
  const { sessionId } = yield* reachedAgentSession(db, id);

  if (sessionId === undefined) return SANDBOX_STATE.STARTING;
  const sandbox = yield* AgentSandbox;

  return yield* sandboxOrUpstream(sandbox.resume(sessionId));
});
