import type { ScopedDatabase } from "@repo/database/core/scoped-db";
import {
  type AgentMessageReactionGiven,
  readAgentMessageReactions,
} from "@repo/database/models/agent-message-reactions";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type ManagerChatReactionGiven,
  readTranscriptReactions,
} from "@repo/database/models/manager-chat-reactions";
import { groupedBy } from "@repo/features/grouped-by";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { Effect } from "effect";

interface ReactionBy {
  readonly name: string;
  readonly by: string;
}

interface ReactionShown {
  readonly name: string;
  readonly count: number;
  readonly users: readonly string[];
}

export function reactionsField(reactions: readonly ReactionShown[]) {
  return reactions.length === 0
    ? undefined
    : { reactions: reactions.map(({ name, count, users }) => ({ name, count, users })) };
}

export function shownReactions(given: readonly ReactionBy[]) {
  return reactionsField(
    [...groupedBy(given, ({ name }) => name)].map(([name, each]) => ({
      name,
      count: each.length,
      users: each.map(({ by }) => by),
    })),
  );
}

export function chatReactionBy(reaction: ManagerChatReactionGiven, agent: string): ReactionBy {
  return {
    name: reaction.kind,
    by: reaction.reactorKind === MANAGER_CHAT_AUTHOR.AGENT ? agent : (reaction.reactorName ?? ""),
  };
}

function peerReactionBy(reaction: AgentMessageReactionGiven): ReactionBy {
  return {
    name: reaction.kind,
    by: agentName({ title: reaction.reactorTitle, model: reaction.reactorModel }),
  };
}

export const transcriptReactions = Effect.fnUntraced(function* (
  db: ScopedDatabase,
  readerId: string,
  agent: Agent,
  entryIds: readonly string[],
) {
  const [members, peers] = yield* Effect.all(
    [
      readTranscriptReactions(db, { agentId: agent.id, entryIds }),
      readAgentMessageReactions(readerId, agent.id, entryIds),
    ],
    { concurrency: "unbounded" },
  );

  return groupedBy(
    [
      ...members.map((each) => ({ on: each.messageId, ...chatReactionBy(each, agentName(agent)) })),
      ...peers.map((each) => ({ on: each.lineId, ...peerReactionBy(each) })),
    ],
    ({ on }) => on,
  );
});
