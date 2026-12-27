import { type Agent, recordAgentRunnerToken } from "@repo/database/models/agent-store";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { Effect, Option } from "effect";
import {
  type FoundPlace,
  type MachineLifecycle,
  type MachinePlace,
  RUNNER_RECORD,
  type RunnerHandle,
  type RunnerMark,
} from "../machine/agent-machine.js";
import { permissionModeOf } from "./permission-mode.js";
import type { RunnerContext } from "./runner-context.js";

export function recordOf(found: FoundPlace, userId: string, agentId: string) {
  return { machine: found.machine, session: found.session, name: found.name, userId, agentId };
}

export function placeOfHandle(handle: RunnerHandle): MachinePlace {
  return {
    machine: handle.machine,
    session: handle.session,
    name: handle.name,
    running: handle.running,
  };
}

export const foundAwake = <E = never, R = never>(
  machine: MachineLifecycle,
  userId: string,
  sessionId: string,
  beforeWake: Effect.Effect<unknown, E, R> = Effect.void,
) =>
  Effect.gen(function* () {
    const found = yield* machine.findPlace(userId, sessionId);

    if (Option.isNone(found) || found.value.frozen !== true) return found;
    yield* beforeWake;
    yield* machine.wake(found.value);

    return yield* machine.findPlace(userId, sessionId);
  });

export const letGo = (
  ctx: RunnerContext,
  found: FoundPlace,
  agentId: string,
  handle: RunnerHandle,
) =>
  Effect.gen(function* () {
    yield* ctx.machine.kill(handle);
    yield* recordAgentRunnerToken(ctx.userId, agentId, null);
    yield* ctx.machine.recordRunner(recordOf(found, ctx.userId, agentId), {
      kind: RUNNER_RECORD.NONE,
    });
  });

export function onAnotherMode(mark: RunnerMark, agent: Agent) {
  return (mark.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS) !== permissionModeOf(agent);
}
