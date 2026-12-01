/**
 * sandbox-reach.ts -- which coding agent's sandbox a member's request reaches, by the Terminal tab's rule, a sandbox or shell that did not answer as the refusal a route answers, and the agent's shells as they stand.
 *
 * Every route that acts in an agent's sandbox for a member, its shells, its
 * resume, and the ports listened on in it, reads the agent through here, so
 * who may reach a sandbox is decided once (`../agent-reach.ts`'s
 * `controlsAgent`).
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, hasRepository, readVisibleAgent } from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import { type ListedSandbox, Sandbox, type SandboxError } from "@repo/sandbox";
import { Effect, Option, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { mayHoldStarterSignIn, reachedAgentById, reachesAgentSandbox } from "../agent-reach.js";
import { agentSandboxName } from "../agent-sandbox-open.js";
import { runHoldsHomeFiles } from "../machine/sandbox-machine.js";
import { AgentSandbox, SHELL_REFUSAL, type ShellRefusal } from "./agent-sandbox.js";

/**
 * Whether the run the sandbox stands in now may be reached by the account,
 * as the sandbox's listing says it: its starter's always; a teammate's only
 * where it holds no sign-in a launch wrote into it (`runHoldsHomeFiles`),
 * which stays in the run until it stops whatever pays for the agent since,
 * as after its starter disconnected the plan.
 */
export function runAdmits(
  userId: string,
  agent: Pick<Agent, "userId">,
  sandbox: ListedSandbox | undefined,
): boolean {
  return agent.userId === userId || !runHoldsHomeFiles(sandbox);
}

/**
 * Whether the account may reach the run the session's sandbox stands in now
 * (`runAdmits`), read from the sandbox's provider for a teammate of an agent
 * whose harness may write a sign-in of its starter's alone
 * (`mayHoldStarterSignIn`) alone, so every other agent is decided with
 * nothing read; any where the agent has not run yet.
 */
export const teammateRunAdmits = (
  userId: string,
  agent: Pick<Agent, "userId" | "model">,
  sessionId: string | undefined,
): Effect.Effect<boolean, SandboxError, Sandbox> =>
  agent.userId === userId || sessionId === undefined || !mayHoldStarterSignIn(agent)
    ? Effect.succeed(true)
    : Effect.map(
        Effect.flatMap(Sandbox, (api) => api.get(agentSandboxName(sessionId))),
        (sandbox) => runAdmits(userId, agent, sandbox),
      );

/**
 * What a Terminal's attach asks again of the run it chose (`AgentSandboxService`'s
 * `attach`): the account still reaches the agent's sandbox by the one rule,
 * read afresh, and the run holds no sign-in of another's (`runAdmits`).
 * Refused where the store could not say.
 */
export const attachAdmits = (userId: string, agent: Agent) => (sandbox: ListedSandbox) =>
  Effect.map(
    reachesAgentSandbox(userId, agent),
    (reaches) => reaches && runAdmits(userId, agent, sandbox),
  ).pipe(Effect.orElseSucceed(() => false));

/** The agent a sandbox route reaches: the session its sandbox is tagged with, and the machine it runs on. */
interface ReachedAgentSession {
  readonly sessionId: string | undefined;
  readonly machine: Agent["machine"];
  /** The agent itself, for a route that reads more of it, such as its repository's run actions. */
  readonly agent: Agent;
}

/**
 * The agent the path names, still standing: the session its sandbox is
 * tagged with, or none where the agent has not run yet, and its machine. An archived agent
 * is gone, as its tab is, and one on its starter's own GitHub token, or one a
 * plan of its starter's alone may pay for, gives its sandbox to its starter
 * alone (`reachesAgentSandbox`).
 */
export const reachedAgentSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
): Effect.fn.Return<ReachedAgentSession, HostedRefusal, DatabaseServices> {
  const { agent } = yield* reachedAgentById(userId, id);

  if (!(yield* hostedStoreOrUnavailable(reachesAgentSandbox(userId, agent)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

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

/**
 * The agent a relay's connection reaches, the Terminal tab's and the
 * tunnel's: visible to the account, still standing, and given to the account
 * by `reachesAgentSandbox`, with a repository, since an agent with none opens no
 * sandbox to reach; and the session its sandbox is tagged with, none before
 * it ran. None where any of that is not so, as a relay closes on no agent.
 * Note that the run it reaches is asked of where a Terminal's attach chooses
 * it (`attachAdmits`), from the sandbox's listing the attach reads anyway,
 * so no read of the provider's is made here.
 */
export function relayReachedAgent(userId: string, agentId: string) {
  return Effect.gen(function* () {
    const found = yield* readVisibleAgent(userId, agentId);

    if (Option.isNone(found) || found.value.archivedAt !== null) return Option.none();
    const agent = found.value;

    // Note that a sandbox of an agent on its starter's own GitHub token, or one a plan of its starter's alone may pay for, is its starter's alone.
    if (!hasRepository(agent) || !(yield* reachesAgentSandbox(userId, agent))) return Option.none();
    const [session] = yield* standingSessionsOf(agent.userId, [agent.conversationId]);

    return Option.some({ agent, sessionId: session?.sessionId });
  });
}

/**
 * A sandbox that could not be asked about, as the upstream's refusal a
 * caller may retry, apart from the store's own unavailable, so the tab can
 * say it was the agent's sandbox that did not answer: the sandbox's
 * provider, or a command in a sandbox it answered for. A sandbox whose
 * snapshot is gone is refused as that, since no retry resumes it. The log
 * names the failure in the sandbox's own words.
 */
export function sandboxOrUpstream<A, R>(
  effect: Effect.Effect<A, SandboxError, R>,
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

/** Why a shell could not be had, as the refusal a route answers. */
export function shellRefusal(refusal: ShellRefusal): HostedRefusal {
  if (refusal.kind === SHELL_REFUSAL.NOT_FOUND) return HOSTED_REFUSAL.NOT_FOUND;

  return refusal.sandbox === SANDBOX_STATE.STARTING
    ? HOSTED_REFUSAL.AGENT_NOT_READY
    : HOSTED_REFUSAL.SANDBOX_STOPPED;
}

/** The agent's shells as they stand now, the answer every change of one returns too. */
export const listedShells = /* @__PURE__ */ Effect.fnUntraced(function* (
  sessionId: string | undefined,
) {
  if (sessionId === undefined) return { sandbox: SANDBOX_STATE.STARTING, terminals: [] };
  const sandbox = yield* AgentSandbox;

  return yield* sandboxOrUpstream(sandbox.terminals(sessionId));
});

/**
 * A shell started in the agent's sandbox, the sandbox resumed first where it
 * stopped, as the developer coming back to it expects: a Terminal tab or a
 * run action opened on a sandbox stopped as nothing held it starts it again
 * and opens into a live shell, by the one resume the sandbox's own Resume
 * takes (`AgentSandbox`'s `resume`). A sandbox the resume leaves starting,
 * as one made again on an image still being prepared, is refused as that.
 */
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
