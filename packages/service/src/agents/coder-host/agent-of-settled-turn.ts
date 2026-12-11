import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgentOfConversation } from "@repo/database/models/agent-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import type { Effect, Option } from "effect";

export type AgentOfSettledTurn = Effect.Effect<
  Option.Option<Agent>,
  StoreFailure,
  DatabaseServices
>;

export function agentOfSettledTurn(
  turn: Pick<SettledAgentTurn, "userId" | "conversationId">,
): AgentOfSettledTurn {
  return readAgentOfConversation(turn.userId, turn.conversationId);
}
