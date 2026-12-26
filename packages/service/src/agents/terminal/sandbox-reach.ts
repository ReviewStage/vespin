import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  type Agent,
  hasRepository,
  readReachedAgent,
  worksAcrossWorkspace,
} from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import type { SandboxError } from "@repo/sandbox";
import { Effect, Option, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { reachedAgentById } from "../agent-reach.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import type { PortProxyRefused } from "../sandbox-port-proxy.js";
import { AgentSandbox, SHELL_REFUSAL, type ShellRefusal } from "./agent-sandbox.js";

interface ReachedAgentSession {
  readonly sessionId: string | undefined;
  readonly machine: Agent["machine"];
  readonly agent: Agent;
}

export const reachedAgentSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<ReachedAgentSession, HostedRefusal, DatabaseServices> {
  const { agent } = yield* reachedAgentById(db, id);

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);

  const [session] = yield* hostedStoreOrUnavailable(
    standingSessionsOf(agent.userId, [agent.conversationId]),
  );

  return {
    sessionId: session?.sessionId,
    machine: agent.machine,
    agent,
  };
});

export const reachedShellSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<ReachedAgentSession, HostedRefusal, DatabaseServices> {
  const reached = yield* reachedAgentSession(db, id);

  if (hostsNoShell(reached.agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return reached;
});

function hostsNoShell(agent: Agent): boolean {
  return runsOnHostVm(agent);
}

export function relayReachedAgent(db: MemberDatabase, agentId: string) {
  return Effect.gen(function* () {
    const found = yield* readReachedAgent(db, agentId);

    if (Option.isNone(found) || found.value.archivedAt !== null) return Option.none();
    const agent = found.value;

    if (!hasRepository(agent) && !worksAcrossWorkspace(agent)) return Option.none();
    const [session] = yield* standingSessionsOf(agent.userId, [agent.conversationId]);

    return Option.some({ agent, sessionId: session?.sessionId });
  });
}

export function sandboxOrUpstream<A, R>(
  effect: Effect.Effect<A, SandboxError | PortProxyRefused, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return effect.pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`an agent's sandbox call failed: ${failure.message}`),
    ),
    Effect.catchTag(
      "SnapshotGone",
      () => Effect.fail(HOSTED_REFUSAL.SANDBOX_SNAPSHOT_GONE),
      () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR),
    ),
  );
}

export function shellRefusal(refusal: ShellRefusal): HostedRefusal {
  if (refusal.kind === SHELL_REFUSAL.NOT_FOUND) return HOSTED_REFUSAL.NOT_FOUND;

  return refusal.sandbox === SANDBOX_STATE.STARTING
    ? HOSTED_REFUSAL.AGENT_NOT_READY
    : HOSTED_REFUSAL.SANDBOX_STOPPED;
}

export const listedShells = /* @__PURE__ */ Effect.fnUntraced(function* (
  sessionId: string | undefined,
) {
  if (sessionId === undefined) return { sandbox: SANDBOX_STATE.STARTING, terminals: [] };
  const sandbox = yield* AgentSandbox;

  return yield* sandboxOrUpstream(sandbox.terminals(sessionId));
});

export const startedWaking = <A, R>(
  sessionId: string,
  start: Effect.Effect<Result.Result<A, ShellRefusal>, SandboxError, R>,
) =>
  Effect.gen(function* () {
    const first = yield* start;

    if (Result.isSuccess(first) || first.failure.kind !== SHELL_REFUSAL.NOT_RUNNING) return first;
    const resumed = yield* (yield* AgentSandbox).resume(sessionId);

    if (resumed !== SANDBOX_STATE.RUNNING) {
      return Result.fail<ShellRefusal>({ kind: SHELL_REFUSAL.NOT_RUNNING, sandbox: resumed });
    }

    return yield* start;
  });
