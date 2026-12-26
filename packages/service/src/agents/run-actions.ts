import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { offersRunActions } from "@repo/features/run-actions-model";
import { Effect, Result } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { cloudRunActionsOf } from "./agent-run-actions.js";
import { withPlacedRecordedSandbox, withRecordedSandbox } from "./agent-sandbox-open.js";
import {
  recordedSandboxBeat,
  recordedSandboxBeatReleased,
  recordedTerminalEnded,
  recordedTerminalOpened,
} from "./sandbox-use.js";
import { AgentSandbox } from "./terminal/agent-sandbox.js";
import {
  listedShells,
  reachedAgentSession,
  sandboxOrUpstream,
  shellRefusal,
  startedWaking,
} from "./terminal/sandbox-reach.js";
import { workspaceEnvironmentOf } from "./workspace-environment.js";

const runsActions = (agent: Pick<Agent, "machine" | "kind" | "repository">) =>
  agent.machine === AGENT_MACHINE.DEVICE || !offersRunActions(agent)
    ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
    : Effect.void;

const runActionOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  actionId: string,
) {
  yield* runsActions(agent);
  const actions = yield* hostedStoreOrUnavailable(cloudRunActionsOf(userId, agent));
  const action = actions.find((each) => each.id === actionId);

  return action ?? (yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND));
});

export const ranRunAction = Effect.fn("web/ranRunAction")(function* (
  db: MemberDatabase,
  agentId: string,
  actionId: string,
) {
  const { sessionId, agent } = yield* reachedAgentSession(db, agentId);
  const action = yield* runActionOf(db.userId, agent, actionId);

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  const environment = yield* hostedStoreOrUnavailable(
    workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL),
  );

  const sandbox = yield* AgentSandbox;

  yield* withRecordedSandbox(sessionId, (sandboxName) =>
    recordedTerminalOpened(sandboxName, action.id),
  );

  const ran = yield* sandboxOrUpstream(
    startedWaking(
      sessionId,
      sandbox.run(sessionId, {
        actionId: action.id,
        label: action.label,
        command: action.command,
        cwd: action.cwd,
        environment,
      }),
    ),
  );

  if (Result.isFailure(ran)) {
    yield* withRecordedSandbox(sessionId, (sandboxName) =>
      recordedTerminalEnded(sandboxName, action.id),
    );

    return yield* Effect.fail(shellRefusal(ran.failure));
  }

  yield* withRecordedSandbox(sessionId, (sandboxName) =>
    recordedTerminalOpened(sandboxName, ran.success.id),
  );

  return { terminal: ran.success };
});

export const stoppedRunAction = Effect.fn("web/stoppedRunAction")(function* (
  db: MemberDatabase,
  agentId: string,
  actionId: string,
) {
  const { sessionId, agent } = yield* reachedAgentSession(db, agentId);
  yield* runsActions(agent);

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const sandbox = yield* AgentSandbox;
  const stopped = yield* sandboxOrUpstream(sandbox.stop(sessionId, actionId));

  if (Result.isFailure(stopped)) return yield* Effect.fail(shellRefusal(stopped.failure));

  return yield* listedShells(sessionId);
});

export const runActionOutput = Effect.fn("web/runActionOutput")(function* (
  db: MemberDatabase,
  agentId: string,
  actionId: string,
  at: number | undefined,
) {
  const { sessionId, agent } = yield* reachedAgentSession(db, agentId);
  yield* runsActions(agent);

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  const sandbox = yield* AgentSandbox;
  const read = yield* sandboxOrUpstream(sandbox.output(sessionId, actionId, at));

  if (Result.isFailure(read)) return yield* Effect.fail(shellRefusal(read.failure));
  const beat = { kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL, holder: actionId };

  if (read.success.running) {
    yield* withPlacedRecordedSandbox(sessionId, (sandboxName) =>
      recordedSandboxBeat(sandboxName, beat),
    );
  } else {
    yield* withRecordedSandbox(sessionId, (sandboxName) =>
      recordedSandboxBeatReleased(sandboxName, beat),
    );
  }

  return read.success;
});
