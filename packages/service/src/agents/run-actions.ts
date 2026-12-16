import type { DatabaseServices } from "@repo/database/core/query";
import { readRunActions } from "@repo/database/models/workspace-sandbox-script-store";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  RUN_ACTION_AVAILABILITY,
  RUN_ACTION_PLACE,
  type RunAction,
  runActionRunsIn,
} from "@repo/features/workspace-sandbox-setup-wire";
import { Effect, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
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

interface RunActionAgent {
  readonly machine?: string | undefined;
  readonly organizationId: string;
  readonly repository: string | null;
}

const runActionRepositoryOf = /* @__PURE__ */ Effect.fnUntraced(function* (agent: RunActionAgent) {
  const repository = agent.repository;

  if (agent.machine === AGENT_MACHINE.DEVICE || repository === null) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return repository;
});

const runActionOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: RunActionAgent,
  actionId: string,
): Effect.fn.Return<RunAction, HostedRefusal, DatabaseServices> {
  const repository = yield* runActionRepositoryOf(agent);
  const actions = yield* hostedStoreOrUnavailable(readRunActions(agent.organizationId, repository));
  const action = actions.find((each) => each.id === actionId);

  if (action === undefined || !runActionRunsIn(action, RUN_ACTION_PLACE.CLOUD)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return {
    id: action.id,
    label: action.label,
    command: action.command,
    ...(action.icon === null ? undefined : { icon: action.icon }),
    ...(action.isDefault ? { isDefault: true } : undefined),
    ...(action.availableIn === RUN_ACTION_AVAILABILITY.BOTH
      ? undefined
      : { availableIn: action.availableIn }),
  };
});

export const ranRunAction = Effect.fn("web/ranRunAction")(function* (
  userId: string,
  agentId: string,
  actionId: string,
) {
  const { sessionId, agent } = yield* reachedAgentSession(userId, agentId);
  const action = yield* runActionOf(agent, actionId);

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
  userId: string,
  agentId: string,
  actionId: string,
) {
  const { sessionId, agent } = yield* reachedAgentSession(userId, agentId);
  yield* runActionRepositoryOf(agent);

  if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const sandbox = yield* AgentSandbox;
  const stopped = yield* sandboxOrUpstream(sandbox.stop(sessionId, actionId));

  if (Result.isFailure(stopped)) return yield* Effect.fail(shellRefusal(stopped.failure));

  return yield* listedShells(sessionId);
});

export const runActionOutput = Effect.fn("web/runActionOutput")(function* (
  userId: string,
  agentId: string,
  actionId: string,
  at: number | undefined,
) {
  const { sessionId, agent } = yield* reachedAgentSession(userId, agentId);
  yield* runActionRepositoryOf(agent);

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
