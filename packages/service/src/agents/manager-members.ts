import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  listAgentsOfLeaver,
  listAgentsUnderManager,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import {
  addManagerMember,
  allowManagerServers,
  leaveWorkspaceManagers,
  listManagerMembers,
  type ManagerDeparture,
  type ManagerMember,
  type ManagerMemberEffect,
  type ManagerNotMadePrivate,
  makeManagerPrivate,
  managersOwnedBy,
  managerToMakePrivate,
  readManagerServers,
  removeManagerMember,
} from "@repo/database/models/manager-member-store";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { MANAGER_MEMBER_ROLE } from "@repo/database/storage-vocabulary";
import { AGENT_ARCHIVER, AGENT_KIND } from "@repo/features/agent-wire";
import type {
  ManagerMembersAnswer,
  ManagerServersAnswer,
} from "@repo/features/manager-members-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { failureKind } from "@repo/runtime/effect";
import { Clock, Effect, Option } from "effect";
import { managedWorkspace } from "../accounts/workspace-access.js";
import { managerAutomationsPaused } from "../automations/automation-cadence.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { archivedAgent } from "./agent-change.js";
import { onPrivateSide } from "./answer-reach.js";
import { MANAGER_SAID, writeManagerSaid } from "./coder-host/manager-chat-row.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import { everyTurnStoppedByStarter } from "./coder-host/stop.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { deploymentSandboxDeletes } from "./session-sandboxes.js";
import { describeUnreachable, SESSION_RESET_OUTCOME } from "./sessions/agent-sessions.js";

const STOPPER = storeWriter({ tools: CODER_TOOL_SET });

const LAST_MEMBER_LEFT = "Its last member left.";

function answerOf(agentId: string, members: readonly ManagerMember[]): ManagerMembersAnswer {
  return {
    agentId,
    members: members.map(({ userId, role }) => ({
      userId,
      owner: role === MANAGER_MEMBER_ROLE.OWNER,
    })),
  };
}

const visibleManager = Effect.fn("web/visibleManager")(function* (
  userId: string,
  managerId: string,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, managerId));

  if (
    Option.isNone(agent) ||
    agent.value.kind !== AGENT_KIND.MANAGER ||
    isChiefOfStaff(agent.value)
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return agent.value;
});

export const privateManager = (userId: string, managerId: string) =>
  Effect.filterOrFail(
    visibleManager(userId, managerId),
    onPrivateSide,
    () => HOSTED_REFUSAL.NOT_FOUND,
  );

function permitted<A>(
  write: ManagerMemberEffect<A, ManagerNotMadePrivate>,
): Effect.Effect<A, HostedRefusal, DatabaseServices> {
  return Effect.flatMap(
    hostedStoreOrUnavailable(
      write.pipe(
        Effect.map((written): Option.Option<A> => Option.some(written)),
        Effect.catchTag("ManagerNotMadePrivate", () => Effect.succeed(Option.none<A>())),
      ),
    ),
    Option.match({
      onNone: () => Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED),
      onSome: Effect.succeed,
    }),
  );
}

export const listManagerMembersAsked = Effect.fn("web/listManagerMembers")(function* (
  userId: string,
  managerId: string,
) {
  yield* privateManager(userId, managerId);

  return answerOf(managerId, yield* hostedStoreOrUnavailable(listManagerMembers(managerId)));
});

export const addManagerMemberAsked = Effect.fn("web/addManagerMember")(function* (
  userId: string,
  managerId: string,
  addedId: string,
) {
  yield* privateManager(userId, managerId);
  const members = yield* hostedStoreOrUnavailable(addManagerMember(userId, managerId, addedId));

  if (Option.isNone(members)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return answerOf(managerId, members.value);
});

const sessionEnded = Effect.fn("web/managerSessionEnded")(function* (manager: Agent) {
  const { userId, conversationId } = manager;

  const sessionId = yield* hostedStoreOrUnavailable(
    recordedRuntimeSession({ userId, conversationId }),
  );

  if (sessionId !== undefined) {
    const ended = yield* (yield* routedSessions(userId)).reset(sessionId).pipe(
      Effect.map(({ outcome }) => outcome !== SESSION_RESET_OUTCOME.FAILED),
      Effect.catchTag("SessionUnreachable", (failure) =>
        Effect.as(
          Effect.logWarning(
            `a private Manager's session was not ended: ${describeUnreachable(failure)}`,
          ),
          false,
        ),
      ),
    );

    if (!ended) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  const now = yield* Clock.currentTimeMillis;
  yield* hostedStoreOrUnavailable(
    Effect.flatMap(STOPPER, (writer) => settleRunnerLostTurns(writer, conversationId, now)),
  );
});

const ownerLeaving = Effect.fn("web/managerOwnerLeaving")(function* (manager: Agent) {
  yield* sessionEnded(manager);
  const members = yield* hostedStoreOrUnavailable(listManagerMembers(manager.id));

  if (members.length > 1) return;
  const leaverId = manager.userId;
  yield* archivedAgent(deploymentSandboxDeletes, STOPPER, leaverId, manager, true, {
    by: AGENT_ARCHIVER.APP,
    userId: leaverId,
    reason: LAST_MEMBER_LEFT,
  });
  yield* hostedStoreOrUnavailable(managerAutomationsPaused(manager.id));
});

export const ownedManagersLeaving = Effect.fn("web/ownedManagersLeaving")(function* (
  workspaceId: string,
  leaverId: string,
) {
  const owned = yield* hostedStoreOrUnavailable(managersOwnedBy(workspaceId, leaverId));
  yield* Effect.forEach(
    owned,
    ({ id }) =>
      Effect.gen(function* () {
        const manager = yield* hostedStoreOrUnavailable(readVisibleAgent(leaverId, id));

        if (Option.isSome(manager)) yield* ownerLeaving(manager.value);
      }),
    { discard: true },
  );
});

export const managersHandedOn = Effect.fn("web/managersHandedOn")(function* (
  leaverId: string,
  workspaceId: string,
) {
  yield* ownedManagersLeaving(workspaceId, leaverId);
  const departures = yield* hostedStoreOrUnavailable(leaveWorkspaceManagers(workspaceId, leaverId));
  yield* Effect.forEach(departures, (departure) => heirTold(leaverId, departure), {
    discard: true,
  });
});

export const heirTold = (leaverId: string, { managerId, heirId }: ManagerDeparture) =>
  Effect.gen(function* () {
    if (heirId === null) return;
    const manager = yield* readVisibleAgent(heirId, managerId);

    if (Option.isNone(manager)) return;
    const names = yield* readAccountNames([leaverId, heirId]);
    const leaver = names.get(leaverId);
    const heir = names.get(heirId);

    if (leaver === undefined || heir === undefined) return;

    const said = yield* writeManagerSaid(manager.value, {
      clientKey: randomUUID(),
      text: `${leaver} left, so ${heir} now owns this Manager and pays for it.`,
      attachments: [],
    });

    if (said.kind !== MANAGER_SAID.KEPT) {
      yield* Effect.logWarning(`a private Manager's new owner was not told: ${said.kind}`);
    }
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a private Manager's new owner was not told: ${failureKind(failure)}`),
    ),
  );

export const removeManagerMemberAsked = Effect.fn("web/removeManagerMember")(function* (
  userId: string,
  managerId: string,
  removedId: string,
) {
  const manager = yield* privateManager(userId, managerId);
  const members = yield* hostedStoreOrUnavailable(listManagerMembers(managerId));
  const removed = members.find((member) => member.userId === removedId);

  if (removed === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (removed.role === MANAGER_MEMBER_ROLE.OWNER && removedId !== userId) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const agents = yield* hostedStoreOrUnavailable(
    listAgentsOfLeaver(manager.organizationId, removedId),
  );

  yield* everyTurnStoppedByStarter(
    STOPPER,
    agents.filter((agent) => agent.privateManagerId === managerId),
  );

  if (removed.role === MANAGER_MEMBER_ROLE.OWNER) {
    yield* ownerLeaving(manager);
  }

  const departure = yield* hostedStoreOrUnavailable(
    removeManagerMember(userId, managerId, removedId),
  );

  if (Option.isNone(departure)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* heirTold(removedId, departure.value);

  return answerOf(
    managerId,
    removedId === userId ? [] : yield* hostedStoreOrUnavailable(listManagerMembers(managerId)),
  );
});

export const managerMadePrivateAsked = Effect.fn("web/makeManagerPrivate")(function* (
  userId: string,
  managerId: string,
) {
  const manager = yield* visibleManager(userId, managerId);
  yield* managedWorkspace(userId, manager.organizationId);

  if (onPrivateSide(manager)) return yield* listManagerMembersAsked(userId, managerId);
  yield* permitted(managerToMakePrivate(managerId));

  const under = yield* hostedStoreOrUnavailable(listAgentsUnderManager(managerId));
  yield* everyTurnStoppedByStarter(STOPPER, [manager, ...under]);

  return answerOf(managerId, yield* permitted(makeManagerPrivate(userId, managerId)));
});

export const managerServersAsked = Effect.fn("web/managerServers")(function* (
  userId: string,
  managerId: string,
): Effect.fn.Return<ManagerServersAnswer, HostedRefusal, DatabaseServices> {
  yield* privateManager(userId, managerId);
  const servers = yield* hostedStoreOrUnavailable(readManagerServers(managerId));

  if (Option.isNone(servers)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { allowedServers: servers.value.allowedServers };
});

export const managerServersAllowed = Effect.fn("web/allowManagerServers")(function* (
  userId: string,
  managerId: string,
  servers: readonly string[],
): Effect.fn.Return<ManagerServersAnswer, HostedRefusal, DatabaseServices> {
  yield* privateManager(userId, managerId);

  if (!(yield* hostedStoreOrUnavailable(allowManagerServers(userId, managerId, servers)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  return yield* managerServersAsked(userId, managerId);
});
