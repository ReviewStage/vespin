import type { DatabaseServices } from "@repo/database/core/query";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { FromMessage } from "@repo/features/manager-chat-live";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import { introduceMadeManager, type ManagerMaker } from "./manager-intro.js";
import { type RequestedStart, type StartServices, startAgent } from "./start.js";
import { summaryOf } from "./stop.js";

export const startManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  userId: string,
  request: ManagerCreateRequest,
  maker: ManagerMaker,
  fromMessage?: FromMessage,
): Effect.fn.Return<RequestedStart, HostedRefusal, StartServices> {
  const { workspaceId } = request;

  if (!(yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const { agent, created, txid } = yield* startAgent(agentSessions, userId, {
    taskId: null,
    workspaceId,
    repository: null,
    extraRepositories: [],
    prompt: undefined,
    blank: true,
    id: request.id,
    idempotencyKey: request.idempotencyKey,
    choice: { model: request.model, effort: request.effort },
    runsOn: request.runsOn,
    title: request.name,
    kind: AGENT_KIND.MANAGER,
    face: request.face,
    instructions: request.instructions === "" ? undefined : request.instructions,
    fromMessage,
  }).pipe(Effect.catchTag("ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)));

  if (created) yield* introduceMadeManager(agentSessions, agent.id, agent.userId, maker);

  const summary = yield* summaryOf(userId, agent);

  return { agent: summary, created, ...(txid === undefined ? undefined : { txid }) };
});
