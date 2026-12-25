import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { stampAgentSaid } from "@repo/database/models/agent-chat-reads";
import { type Agent, RUNNING_TURN_STATUSES } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  managerChatIdsOf,
  queryManagerChat,
  readManagerChatMessage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { latestTurnOf } from "@repo/database/models/message-reads";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_INTENT,
  type ManagerChatAttachment,
  type ManagerChatIntent,
} from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { Clock, Effect, Option } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";

export interface ManagerChatSaid {
  readonly clientKey: string;
  readonly text: string;
  readonly attachments: readonly ManagerChatAttachment[];
  readonly inReplyTo?: string | undefined;
  readonly intent?: ManagerChatIntent | undefined;
}

export const MANAGER_SAID = {
  KEPT: "kept",
  NO_THREAD: "no-thread",
  UNKEPT: "unkept",
} as const;

export type ManagerSaid =
  | {
      readonly kind: typeof MANAGER_SAID.KEPT;
      readonly id: string;
      readonly threadRoot: string | null;
      readonly repeated: boolean;
    }
  | { readonly kind: typeof MANAGER_SAID.NO_THREAD }
  | { readonly kind: typeof MANAGER_SAID.UNKEPT };

const TURN_MESSAGES = 100;

export const runningTurnOf = (manager: Pick<Agent, "userId" | "conversationId">) =>
  Effect.map(latestTurnOf(manager.userId, manager.conversationId), (turn) =>
    turn !== undefined && RUNNING_TURN_STATUSES.has(turn.status) ? turn.id : null,
  );

export function writeManagerSaid(
  manager: Agent,
  said: ManagerChatSaid,
): Effect.Effect<ManagerSaid, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turnId = yield* runningTurnOf(manager);
    const now = new Date(yield* Clock.currentTimeMillis);

    for (const id of managerChatIdsOf(said.clientKey)) {
      const outcome = yield* writeManagerChatMessage(yield* memberDb(manager.userId), {
        agentId: manager.id,
        id,
        clientKey: said.clientKey,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: agentName(manager),
        text: said.text,
        attachments: said.attachments,
        inReplyTo: said.inReplyTo ?? null,
        broadcast: false,
        intent: said.intent ?? null,
        turnId,
        lineId: null,
        now,
      });

      if (outcome.status === MANAGER_CHAT_OUTCOME.DONE) {
        const { id, threadRoot, createdAt } = outcome.message;

        const saidAt =
          outcome.repeated === true ? createdAt : new Date(yield* Clock.currentTimeMillis);

        if (said.intent !== MANAGER_CHAT_INTENT.QUIET) {
          yield* stampAgentSaid(manager.id, saidAt).pipe(
            Effect.tapError(logStoreFailure),
            Effect.ignore,
          );
        }

        return {
          kind: MANAGER_SAID.KEPT,
          id,
          threadRoot,
          repeated: outcome.repeated === true,
        } as const;
      }

      if (outcome.status === MANAGER_CHAT_OUTCOME.NO_THREAD)
        return { kind: MANAGER_SAID.NO_THREAD } as const;

      if (outcome.status !== MANAGER_CHAT_OUTCOME.ID_TAKEN)
        return { kind: MANAGER_SAID.UNKEPT } as const;
    }

    return { kind: MANAGER_SAID.UNKEPT } as const;
  });
}

export function turnThreadOf(
  manager: Agent,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turnId = yield* runningTurnOf(manager);

    if (turnId === null) return undefined;

    const taken = yield* queryManagerChat(yield* memberDb(manager.userId), manager.id, {
      takenBy: turnId,
      limit: TURN_MESSAGES,
    });

    const places = new Set(taken.map((message) => message.threadRoot));

    const [place] = places;

    return places.size === 1 && place !== null && place !== undefined ? place : undefined;
  });
}

export function chatThreadNote(
  agent: Agent,
  key: string,
): Effect.Effect<string, never, DatabaseServices> {
  if (agent.kind !== AGENT_KIND.MANAGER) return Effect.succeed("");

  return Effect.flatMap(memberDb(agent.userId), (db) =>
    readManagerChatMessage(db, agent.id, key),
  ).pipe(
    Effect.map((message) =>
      Option.isSome(message)
        ? `this ask stands on your chat message ${key}: reply with ${AGENT_TOOL.SEND_TO_USER} in thread_ts ${key}`
        : "",
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => ""),
  );
}
