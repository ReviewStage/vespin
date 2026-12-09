import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  queueDeviceAgentLine,
  queueGoneDeviceAgentDiscard,
} from "@repo/database/models/device-agent-store";
import { hostSandboxesTagged } from "@repo/database/models/host-sandboxes";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { Sandbox } from "@repo/sandbox";
import { Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";
import { AGENT_TAG } from "./agent-sandbox-open.js";
import { holdingRunner } from "./coder-host/runner-lease.js";
import { runsInSandbox, runsOnHostVm } from "./machine/in-sandbox.js";

const hostVmsDeleted = /* @__PURE__ */ Effect.fnUntraced(function* (agentId: string) {
  const sandbox = yield* Sandbox;
  const rows = yield* hostSandboxesTagged(AGENT_TAG, agentId);
  const standing = rows.filter((row) => row.desiredState !== HOST_SANDBOX_STATE.DELETED);

  yield* Effect.forEach(
    standing,
    ({ name }) =>
      sandbox
        .deleteDrive(name)
        .pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`an archived agent's host VM was not deleted: ${failure._tag}`),
          ),
        ),
    { discard: true },
  );
});

const hostVmsDeletedWhileArchived = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "id" | "userId">,
) {
  const read = yield* readAgent(agent.userId, agent.id);

  if (Option.isNone(read) || !runsOnHostVm(read.value)) return;
  yield* holdingRunner(
    agent.id,
    Effect.gen(function* () {
      const current = yield* readAgent(agent.userId, agent.id);

      if (Option.isNone(current) || current.value.archivedAt === null) return;
      yield* hostVmsDeleted(agent.id);
    }),
  );
});

const discardedWhileArchived = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Pick<Agent, "id" | "userId">,
) {
  const read = yield* readAgent(agent.userId, agent.id);

  if (Option.isNone(read) || runsInSandbox(read.value)) return;
  yield* holdingRunner(
    agent.id,
    Effect.gen(function* () {
      const current = yield* readAgent(agent.userId, agent.id);

      if (Option.isNone(current) || current.value.archivedAt === null) return;
      yield* queueDeviceAgentLine(agent.userId, {
        agentId: agent.id,
        kind: DEVICE_AGENT_LINE_KIND.DISCARD,
        payload: {},
      });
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

export const hostVmsDeletedOrLogged = (agent: Pick<Agent, "id" | "userId">) =>
  hostVmsDeletedWhileArchived(agent).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an archived agent's host VM was not deleted: ${failure._tag}`),
    ),
  );

export const hostVmsDeletedAfterResponse = (agents: ReadonlyArray<Pick<Agent, "id" | "userId">>) =>
  afterResponse(
    "an archived agent's host VM delete",
    Effect.forEach(agents, hostVmsDeletedOrLogged, { discard: true }),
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
