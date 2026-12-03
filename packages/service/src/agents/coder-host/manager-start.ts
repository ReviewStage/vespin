/**
 * manager-start.ts -- a Manager made from what the New Manager dialog asks, on the one start path.
 *
 * A Manager is an agent of kind `manager` on no task (`WorkspaceWhere`),
 * started by the account that asks, which owns it: it stands in the
 * workspace the request names, which that account must be a member of. It
 * is made in no repository, whatever an older client's request still
 * names, since every Manager works in its workspace's repositories, read as
 * its machine starts. Its name is
 * its title from the start, so no model is asked to name it. It starts
 * blank, handed no prompt, and is then sent its kickoff (`manager-intro.ts`),
 * which opens its first turn on its own introduction, unless the caller
 * hands it a first message that opens it instead; a kickoff not sent never
 * fails the make. It
 * wears the face the request picks, or else the store's pick
 * (`manager-faces.ts`), and keeps the instructions it writes, if any. A workspace the
 * account is not in reads as none. Everything else, the retry under its key
 * among it, refuses and answers as any Start does (`startAgent`).
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import { introduceMadeManager } from "./manager-intro.js";
import { type RequestedStart, type StartServices, startAgent } from "./start.js";
import { summaryOf } from "./stop.js";

/** How a Manager is made beyond its request: whether the caller hands it a first message that opens its first turn, so it sends no introduction. */
export interface ManagerMaking {
  readonly opening?: boolean | undefined;
}

/** Makes the account's Manager as the request asks, or answers the one a retry under its key already made. */
export const startManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  userId: string,
  request: ManagerCreateRequest,
  making: ManagerMaking = {},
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
    idempotencyKey: request.idempotencyKey,
    choice: { model: request.model, effort: request.effort },
    runsOn: request.runsOn,
    title: request.name,
    kind: AGENT_KIND.MANAGER,
    face: request.face,
    // Note that empty instructions are none, so the Manager is made without them.
    instructions: request.instructions === "" ? undefined : request.instructions,
  }).pipe(Effect.catchTag("ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)));

  if (created && making.opening !== true)
    yield* introduceMadeManager(agentSessions, agent.id, userId);

  const summary = yield* summaryOf(userId, agent);

  return { agent: summary, created, ...(txid === undefined ? undefined : { txid }) };
});
