import { type Agent, readAgent, readAgentRouting } from "@repo/database/models/agent-store";
import { holdsSession, markSessionBroken } from "@repo/database/models/claude-session-segments";
import {
  queueDeviceAgentLine,
  queueGoneDeviceAgentDiscard,
} from "@repo/database/models/device-agent-store";
import {
  type HostSandbox,
  hostSandboxesTagged,
  standingHostSandboxesOf,
} from "@repo/database/models/host-sandboxes";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";
import { AGENT_TAG } from "./agent-sandbox-open.js";
import { holdingRunner } from "./coder-host/runner-lease.js";
import { hostVmSandbox } from "./machine/host-sandbox.js";
import { runsInSandbox, runsOnHostVm } from "./machine/in-sandbox.js";

const ACCOUNT_HOST_VMS = {
  CONCURRENCY: 4,
  BUDGET: Duration.seconds(15),
} as const;

const vmsDeleted = /* @__PURE__ */ Effect.fnUntraced(function* (
  rows: readonly HostSandbox[],
  whose: string,
) {
  const sandbox = yield* hostVmSandbox;
  const standing = rows.filter((row) => row.desiredState !== HOST_SANDBOX_STATE.DELETED);

  yield* Effect.forEach(
    standing,
    ({ name }) =>
      sandbox
        .delete(name)
        .pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`${whose} host VM was not deleted: ${failure._tag}`),
          ),
        ),
    { discard: true },
  );
});

const hostVmsDeleted = (agentId: string, whose: string) =>
  Effect.flatMap(hostSandboxesTagged(AGENT_TAG, agentId), (rows) => vmsDeleted(rows, whose));

const byAgent = (rows: readonly HostSandbox[]) => {
  const grouped = new Map<string | undefined, HostSandbox[]>();

  for (const row of rows) {
    const agentId = row.tags[AGENT_TAG];
    grouped.set(agentId, [...(grouped.get(agentId) ?? []), row]);
  }

  return [...grouped];
};

const accountVmsDeleted = ([agentId, rows]: readonly [string | undefined, HostSandbox[]]) => {
  const whose = "a deleted account's";

  return (
    agentId === undefined
      ? vmsDeleted(rows, whose)
      : holdingRunner(agentId, hostVmsDeleted(agentId, whose))
  ).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a deleted account's host VM was not deleted: ${failure._tag}`),
    ),
  );
};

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
      yield* hostVmsDeleted(agent.id, "an archived agent's");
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

      const queued = yield* queueDeviceAgentLine(agent.userId, {
        agentId: agent.id,
        kind: DEVICE_AGENT_LINE_KIND.DISCARD,
        payload: {},
      });

      if (Option.isNone(queued)) return;
      const routing = yield* readAgentRouting(agent.userId, agent.id);

      const own = Option.getOrUndefined(
        Option.flatMapNullishOr(routing, (read) => read.nativeSession),
      );

      if (own === undefined) return;
      const { conversationId } = current.value;
      const target = { userId: agent.userId, conversationId };

      if (!(yield* holdsSession(target, own))) {
        yield* markSessionBroken(target, own);
      }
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

export const accountHostVmsDeleted = (userId: string) =>
  standingHostSandboxesOf(userId).pipe(
    Effect.flatMap((rows) =>
      Effect.forEach(byAgent(rows), accountVmsDeleted, {
        concurrency: ACCOUNT_HOST_VMS.CONCURRENCY,
        discard: true,
      }),
    ),
    Effect.timeoutOption(ACCOUNT_HOST_VMS.BUDGET),
    Effect.flatMap((finished) =>
      Option.isSome(finished)
        ? Effect.void
        : Effect.logWarning("a deleted account's host VMs were not all deleted within its budget"),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`a deleted account's host VMs could not be read: ${failure._tag}`),
    ),
  );

export const hostVmsDeletedWithAgents = (
  agents: ReadonlyArray<Pick<Agent, "id" | "machine" | "sandboxProvider">>,
) => {
  const onHostVms = agents.filter(runsOnHostVm);

  return onHostVms.length === 0
    ? Effect.void
    : afterResponse(
        "a deleted agent's host VM delete",
        Effect.forEach(onHostVms, ({ id }) => hostVmsDeleted(id, "a deleted agent's"), {
          discard: true,
        }),
      );
};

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
