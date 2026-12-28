import type { DatabaseServices } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  readAgentStarter,
  readReachedAgent,
  readShownAgent,
  type ShownAgent,
} from "@repo/database/models/agent-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import type { ConversationTarget, LineSender } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { Effect, Option, type Scope } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  resolvedUserId,
  type UserIdResolver,
  uuidOf,
} from "../http/http-effect.js";

export interface AccountResolving {
  readonly resolveUserId: UserIdResolver;
}

const AGENT_ID_QUERY = "id";

export interface ReachedAgent {
  readonly userId: string;
  readonly agent: Agent;
  readonly target: ConversationTarget;
}

export const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountResolving,
  request: Request,
): Effect.fn.Return<ReachedAgent, HostedRefusal, DatabaseServices | Scope.Scope> {
  const agentId = yield* uuidOf(request, AGENT_ID_QUERY);
  const userId = yield* resolvedUserId(seams, request);

  return yield* reachedAgentById(yield* memberDb(userId), agentId);
});

export const reachedAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<ReachedAgent, HostedRefusal, DatabaseServices> {
  const agent = yield* hostedStoreOrUnavailable(readReachedAgent(db, yield* pathUuid(id)));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return {
    userId: db.userId,
    agent: agent.value,
    target: { userId: agent.value.userId, conversationId: agent.value.conversationId },
  };
});

export interface AgentShown {
  readonly userId: string;
  readonly agent: ShownAgent;
  readonly target: ConversationTarget;
}

export const shownAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  id: string,
): Effect.fn.Return<AgentShown, HostedRefusal, DatabaseServices> {
  const agent = yield* hostedStoreOrUnavailable(readShownAgent(db, yield* pathUuid(id)));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return {
    userId: db.userId,
    agent: agent.value,
    target: {
      userId: agent.value.userId ?? NO_OWNER,
      conversationId: agent.value.conversationId,
    },
  };
});

export function handedAs(userId: string, target: Agent): string {
  return target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? target.userId : userId;
}

export const handedForOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: Agent,
  sender: LineSender | undefined,
) {
  if (target.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF || sender?.kind !== MESSAGE_SENDER.AGENT) {
    return Option.none<string>();
  }

  const starter = yield* readAgentStarter(sender.agentId);

  if (Option.isSome(starter) && starter.value === target.userId) return Option.none<string>();

  return Option.some(Option.getOrElse(starter, () => ""));
});

export function handedForMember(handedFor: string, target: Agent) {
  return isWorkspaceMember(handedFor, target.organizationId);
}
