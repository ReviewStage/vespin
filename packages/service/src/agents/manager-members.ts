import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  listAgentsOfLeaver,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import {
  addManagerMember,
  allowManagerServers,
  handOverManager,
  leaveWorkspaceManagers,
  listManagerMembers,
  listManagerPeople,
  type ManagerDeparture,
  type ManagerMember,
  type ManagerMemberEffect,
  type ManagerNotMadePrivate,
  type ManagerNotMadePublic,
  makeManagerPrivate,
  makeManagerPublic,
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
import { managerAutomationsPaused } from "../automations/automation-cadence.js";
import type { GitHubApp } from "../github/github-app.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import { archivedAgent } from "./agent-change.js";
import { everyServerNameOf } from "./agent-runtime/servers.js";
import { onPrivateSide } from "./answer-reach.js";
import { MANAGER_SAID, writeManagerSaid } from "./coder-host/manager-chat-row.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import { everyTurnStoppedByStarter } from "./coder-host/stop.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { deploymentSandboxDeletes } from "./session-sandboxes.js";
import { SESSION_RESET_OUTCOME } from "./sessions/agent-sessions.js";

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

export const visibleManager = Effect.fn("web/visibleManager")(function* (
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

function permitted<A>(
  write: ManagerMemberEffect<A, ManagerNotMadePrivate | ManagerNotMadePublic>,
): Effect.Effect<A, HostedRefusal, DatabaseServices> {
  return Effect.flatMap(
    hostedStoreOrUnavailable(
      write.pipe(
        Effect.map((written): Option.Option<A> => Option.some(written)),
        Effect.catchTags({
          ManagerNotMadePrivate: () => Effect.succeed(Option.none<A>()),
          ManagerNotMadePublic: () => Effect.succeed(Option.none<A>()),
        }),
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
  yield* visibleManager(userId, managerId);

  return answerOf(managerId, yield* hostedStoreOrUnavailable(listManagerPeople(managerId)));
});

export const addManagerMemberAsked = Effect.fn("web/addManagerMember")(function* (
  userId: string,
  managerId: string,
  addedId: string,
) {
  yield* visibleManager(userId, managerId);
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
    const reset = yield* (yield* routedSessions(userId)).reset(sessionId);

    if (reset.outcome === SESSION_RESET_OUTCOME.FAILED) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }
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
  heirId === null
    ? Effect.void
    : newOwnerTold(
        leaverId,
        managerId,
        heirId,
        (leaver, heir) =>
          `${leaver} left, so ${heir} now owns this Manager, and it runs on their subscriptions and API keys.`,
      );

const newOwnerTold = (
  formerId: string,
  managerId: string,
  heirId: string,
  saidOf: (former: string, heir: string) => string,
) =>
  Effect.gen(function* () {
    const manager = yield* readVisibleAgent(heirId, managerId);

    if (Option.isNone(manager)) return;
    const names = yield* readAccountNames([formerId, heirId]);
    const former = names.get(formerId);
    const heir = names.get(heirId);

    if (former === undefined || heir === undefined) return;

    const said = yield* writeManagerSaid(manager.value, {
      clientKey: randomUUID(),
      text: saidOf(former, heir),
      attachments: [],
    });

    if (said.kind !== MANAGER_SAID.KEPT) {
      yield* Effect.logWarning(`a Manager's new owner was not told: ${said.kind}`);
    }
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a Manager's new owner was not told: ${failureKind(failure)}`),
    ),
  );

export const removeManagerMemberAsked = Effect.fn("web/removeManagerMember")(function* (
  userId: string,
  managerId: string,
  removedId: string,
) {
  const manager = yield* visibleManager(userId, managerId);
  const isPrivate = onPrivateSide(manager);
  const members = yield* hostedStoreOrUnavailable(listManagerPeople(managerId));
  const removed = members.find((member) => member.userId === removedId);

  if (removed === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (removed.role === MANAGER_MEMBER_ROLE.OWNER && !(isPrivate && removedId === userId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  if (isPrivate) {
    const agents = yield* hostedStoreOrUnavailable(
      listAgentsOfLeaver(manager.organizationId, removedId),
    );

    yield* everyTurnStoppedByStarter(
      STOPPER,
      agents.filter((agent) => agent.privateManagerId === managerId),
    );
  }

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
    isPrivate && removedId === userId
      ? []
      : yield* hostedStoreOrUnavailable(listManagerPeople(managerId)),
  );
});

type ServersServices = DatabaseServices | IntegrationConnect | GitHubApp;

const standingServers = Effect.fnUntraced(function* (
  manager: Agent,
): Effect.fn.Return<readonly string[], HostedRefusal, ServersServices> {
  const chosen = yield* hostedStoreOrUnavailable(readManagerServers(manager.id));

  return Option.isSome(chosen)
    ? chosen.value
    : yield* hostedStoreOrUnavailable(everyServerNameOf(manager.organizationId, manager.userId));
});

export const managerMadePrivateAsked = Effect.fn("web/makeManagerPrivate")(function* (
  userId: string,
  managerId: string,
) {
  const manager = yield* visibleManager(userId, managerId);

  if (onPrivateSide(manager)) return yield* listManagerMembersAsked(userId, managerId);
  yield* permitted(managerToMakePrivate(managerId));

  const standing = yield* standingServers(manager);

  return answerOf(managerId, yield* permitted(makeManagerPrivate(userId, managerId, standing)));
});

export const managerMadePublicAsked = Effect.fn("web/makeManagerPublic")(function* (
  userId: string,
  managerId: string,
) {
  const manager = yield* visibleManager(userId, managerId);

  if (!onPrivateSide(manager)) return yield* listManagerMembersAsked(userId, managerId);

  return answerOf(managerId, yield* permitted(makeManagerPublic(userId, managerId)));
});

export const managerHandedOverAsked = Effect.fn("web/handOverManager")(function* (
  userId: string,
  managerId: string,
  heirId: string,
) {
  const manager = yield* visibleManager(userId, managerId);

  if (manager.userId !== userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* visibleManager(heirId, managerId);
  const people = yield* hostedStoreOrUnavailable(listManagerPeople(managerId));

  if (heirId === userId || !people.some((person) => person.userId === heirId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  yield* sessionEnded(manager);
  const handed = yield* hostedStoreOrUnavailable(handOverManager(userId, managerId, heirId));

  if (Option.isNone(handed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* newOwnerTold(
    userId,
    managerId,
    heirId,
    (former, heir) =>
      `${former} handed this Manager over to ${heir}, who now owns it. It runs on their subscriptions and API keys.`,
  );

  return answerOf(managerId, handed.value);
});

export const managerServersAsked = Effect.fn("web/managerServers")(function* (
  userId: string,
  managerId: string,
): Effect.fn.Return<ManagerServersAnswer, HostedRefusal, ServersServices> {
  const manager = yield* visibleManager(userId, managerId);

  return { allowedServers: yield* standingServers(manager) };
});

export const managerServersAllowed = Effect.fn("web/allowManagerServers")(function* (
  userId: string,
  managerId: string,
  servers: readonly string[],
): Effect.fn.Return<ManagerServersAnswer, HostedRefusal, ServersServices> {
  yield* visibleManager(userId, managerId);

  if (!(yield* hostedStoreOrUnavailable(allowManagerServers(userId, managerId, servers)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  return yield* managerServersAsked(userId, managerId);
});
