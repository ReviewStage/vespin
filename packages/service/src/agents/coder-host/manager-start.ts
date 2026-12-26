import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { managerTemplateMatchingInstructions } from "@repo/features/manager-templates";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import type { WorkCause } from "./from-message.js";
import { introduceMadeManager } from "./manager-intro.js";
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
  cause?: WorkCause,
): Effect.fn.Return<RequestedStart, HostedRefusal, StartServices> {
  const { workspaceId } = request;

  if (!(yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const rawInstructions = request.instructions === "" ? undefined : request.instructions;

  const matchedTemplate =
    rawInstructions === undefined
      ? undefined
      : managerTemplateMatchingInstructions(rawInstructions);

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
    managerTemplate: matchedTemplate,
    instructions: matchedTemplate === undefined ? rawInstructions : undefined,
    privateTo: request.privateTo,
    cause,
  }).pipe(Effect.catchTag("ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)));

  if (created) yield* introduceMadeManager(agentSessions, agent.id, agent.userId);

  const summary = yield* summaryOf(yield* memberDb(userId), agent);

  return { agent: summary, created, ...(txid === undefined ? undefined : { txid }) };
});
