/**
 * manager-chat.ts -- one page of a Manager's chat, bound: its statement, the tables it reads, the topics that wake it, and who it admits.
 *
 * The statement reads what `readManagerChatPage` reads for one page, one
 * row past it: the messages of the chat of a Manager the account reaches
 * (`agentReachableBy`), newest first, before the `seq` the read names where
 * it names one. The account's membership of the Manager's workspace is
 * joined, so a member taken out of the workspace stops hearing the chat at
 * once rather than at the next seal. Each message carries its reactions as
 * lists of one length (`manager-chat-rows.ts`), every kind to a build that
 * reads any and 👍 and 👎 alone to one before, as the service binds from
 * the build asking (`reactionsLiveParam`). It reads no clock, as a live read must
 * (`live-statement.ts`).
 *
 * It is woken by a message written, edited, or deleted, a reaction given
 * or taken off, and by the Manager's own row, all of which name the agent, and by the account's
 * membership, which names the account.
 */

import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { agentReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member } from "@repo/database/schemas/auth";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerChatMessageSync,
  managerChatReactionSync,
  memberSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_PAGE, MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { and, desc, eq, lt, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { reactionsLiveParam } from "../../agents/reaction-emoji.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { managerChatMessageColumns } from "../manager-chat-rows.js";

/** A `seq` as its query spells it: a whole number, which the chat's identity never passes the safe range of. */
const SEQ = /^\d{1,15}$/u;

/** The condition the page stands before: none where the read names no `before`, the messages older than it where it spells a `seq`, and none at all where it spells something else. */
function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? lt(managerChatMessage.seq, Number(before)) : sql`false`;
}

/** The page's messages, one past the page, as `readManagerChatPage` reads them, each with its reactions. */
function messagesStatement(userId: string, agentId: string, before: string, reactions: string) {
  return liveRowsStatement(
    MANAGER_CHAT_READ.parts.messages,
    {
      ordered: false,
      ...managerChatMessageColumns(userId, reactions),
    },
    (selection) =>
      ownOrder(
        queryBuilder
          .select(selection)
          .from(managerChatMessage)
          .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
          .innerJoin(
            member,
            and(eq(member.organizationId, agentTable.organizationId), eq(member.userId, userId)),
          )
          .where(
            and(
              eq(managerChatMessage.agentId, agentId),
              eq(agentTable.kind, AGENT_KIND.MANAGER),
              agentReachableBy(userId),
              beforeOf(before),
            ),
          )
          // Note that the page is taken by an order of its own, which the reader's declared order matches, and one row past it says an older page stands.
          .orderBy(desc(managerChatMessage.seq))
          .limit(MANAGER_CHAT_PAGE + 1),
      ),
  );
}

export const managerChatRead = bindLiveRead(MANAGER_CHAT_READ, {
  reads: [
    managerChatMessageSync,
    managerChatReactionSync,
    agentSync,
    memberSync,
    userSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, before, reactions }) => ({
    messages: messagesStatement(userId, id, before, reactions),
  }),
  serve: (_params, _query, request) => Effect.succeed({ reactions: reactionsLiveParam(request) }),
  admit: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isSome(agent) && agent.value.kind === AGENT_KIND.MANAGER
        ? Effect.void
        : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
    ),
});
