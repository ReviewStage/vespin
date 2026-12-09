import { agentSessionSandboxesOf } from "@repo/database/models/agent-session-sandboxes";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  queueDeviceAgentLine,
  queueGoneDeviceAgentDiscard,
} from "@repo/database/models/device-agent-store";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import { holdingRunner } from "./coder-host/runner-lease.js";
import { runsInSandbox, runsOnHostVm } from "./machine/in-sandbox.js";
import { agentSandboxPlacement } from "./sandbox-placement.js";

const hostVmsDeleted = (agentId: string) =>
  Effect.gen(function* () {
    const registry = yield* Effect.serviceOption(SandboxRegistry);

    if (Option.isNone(registry)) {
      return yield* Effect.logWarning(
        "an archived host agent's VMs were left: no sandbox registry",
      );
    }

    const placement = yield* agentSandboxPlacement(agentId).pipe(
      Effect.provideService(SandboxRegistry, registry.value),
    );

    const api = yield* registry.value.open(placement);
    const sessions = yield* agentSessionSandboxesOf(agentId);

    yield* Effect.forEach(sessions, ({ instanceId }) => api.delete(instanceId), {
      discard: true,
    });
  });

const deviceLineQueued = (agent: Pick<Agent, "id" | "userId">) =>
  queueDeviceAgentLine(agent.userId, {
    agentId: agent.id,
    kind: DEVICE_AGENT_LINE_KIND.DISCARD,
    payload: {},
  });

const discardedWhileArchived = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "id" | "userId">,
) {
  const read = yield* readAgent(agent.userId, agent.id);

  if (Option.isNone(read)) return;
  const onHostVm = runsOnHostVm(read.value);

  if (runsInSandbox(read.value) && !onHostVm) return;
  yield* holdingRunner(
    agent.id,
    Effect.gen(function* () {
      const current = yield* readAgent(agent.userId, agent.id);

      if (Option.isNone(current) || current.value.archivedAt === null) return;
      yield* onHostVm ? hostVmsDeleted(agent.id) : deviceLineQueued(agent);
    }),
  );
});

export const discardedOrLogged = (agent: Pick<Agent, "id" | "userId">) =>
  discardedWhileArchived(agent).pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`an archived agent was not discarded from its device: ${failure._tag}`),
        false,
      ),
    ),
  );

export const discardedWithWorkspace = (
  agents: readonly {
    readonly userId: string;
    readonly agentId: string;
    readonly deviceId: string;
  }[],
) =>
  Effect.forEach(
    agents,
    ({ userId, ...agent }) =>
      queueGoneDeviceAgentDiscard(userId, agent).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `a deleted workspace's agent was not discarded from its device: ${failure._tag}`,
          ),
        ),
      ),
    { discard: true },
  );
