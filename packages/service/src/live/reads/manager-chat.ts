/**
 * manager-chat.ts -- one page of a Manager's chat, and one page of a thread of it, bound: their statements, the tables they read, the topics that wake them, and who they admit.
 *
 * The chat's statement reads what `readManagerChatPage` reads for one page,
 * one row past it: the messages of the chat of a Manager the account reaches
 * (`agentReachableBy`), newest first, before the `seq` the read names where
 * it names one. A reader paging by the chat's own messages
 * (`MANAGER_CHAT_PAGING`) is answered those alone, `MANAGER_CHAT_TOP_PAGE` a
 * page, each with its thread's summary: how many replied, when last, and
 * who, by the `(agent_id, thread_root)` index; one that names no paging, as a
 * released reader, `MANAGER_CHAT_PAGE` messages, replies among them. A
 * thread's statement reads its root and replies, `MANAGER_CHAT_THREAD_PAGE`
 * a page the same way. The account's membership of the Manager's workspace
 * is joined, so a member taken out of the workspace stops hearing the chat at
 * once rather than at the next seal. Each message carries its reactions as
 * lists of one length (`manager-chat-rows.ts`). Neither reads a clock, as a
 * live read must (`live-statement.ts`).
 *
 * Each is woken by a message written, edited, or deleted, a reaction given
 * or taken off, and by the Manager's own row, all of which name the agent,
 * and by the account's membership, which names the account.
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
import {
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_PAGE,
  MANAGER_CHAT_THREAD_READ,
  MANAGER_CHAT_TOP_PAGE,
} from "@repo/features/manager-chat-live";
import { and, desc, eq, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { chatAskLiveStatements } from "../../inbox/inbox-store.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { managerChatMessageColumns, managerChatThreadColumns } from "../manager-chat-rows.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";

/** A `seq` as its query spells it: a whole number, which the chat's identity never passes the safe range of. */
const SEQ = /^\d{1,15}$/u;

/** The condition the page stands before: none where the read names no `before`, the messages older than it where it spells a `seq`, and none at all where it spells something else. */
function beforeOf(before: string): SQL | undefined {
  if (before === "") return undefined;

  return SEQ.test(before) ? lt(managerChatMessage.seq, Number(before)) : sql`false`;
}

/** Which messages a page reads and how many, one past the page: the chat's, or one thread's of it. */
interface PageSpan {
  readonly from: SQL | undefined;
  readonly limit: number;
  /** Whether each message carries its thread's summary, as the chat's own messages paged by them do. */
  readonly summarized: boolean;
}

/** The chat's page before `before`, paged as the reader asked (`paging`): its own messages alone, each with its thread's summary, or, where it named none, as a released reader asks, messages and replies alike. */
function chatSpan(before: string, paging: string): PageSpan {
  return paging === MANAGER_CHAT_PAGING.TOP
    ? {
        from: and(isNull(managerChatMessage.threadRoot), beforeOf(before)),
        limit: MANAGER_CHAT_TOP_PAGE + 1,
        summarized: true,
      }
    : { from: beforeOf(before), limit: MANAGER_CHAT_PAGE + 1, summarized: false };
}

/**
 * A page of the thread `message` stands in, before `before`: its replies,
 * and its root apart from them, which every page carries. Note that the read
 * may name any message of the thread, the root or a reply, as a link to a
 * reply names it alone, so the thread is the one the message stands in, read
 * from the chat itself.
 */
function threadSpans(agentId: string, message: string, before: string) {
  const named = alias(managerChatMessage, "named");

  const root = sql`coalesce((
    select coalesce(${named.threadRoot}, ${named.id}) from ${managerChatMessage} as ${sql.identifier("named")}
    where ${named.agentId} = ${agentId} and ${named.id} = ${message}
  ), ${message})`;

  return {
    replies: {
      from: and(eq(managerChatMessage.threadRoot, root), beforeOf(before)),
      limit: MANAGER_CHAT_THREAD_PAGE + 1,
      summarized: false,
    } satisfies PageSpan,
    // Note that the root carries its thread's summary, the service's word on the whole thread, which a reader holding only the newest replies counts it by.
    root: { from: eq(managerChatMessage.id, root), limit: 1, summarized: true } satisfies PageSpan,
  };
}

/** The span's messages, one past the page, as `readManagerChatPage` reads them, each with its reactions, and its thread's summary where the span says. */
function messagesStatement(userId: string, agentId: string, span: PageSpan) {
  const message = managerChatMessageColumns(userId);
  const thread = managerChatThreadColumns(span.summarized);

  return liveRowsStatement(
    MANAGER_CHAT_READ.parts.messages,
    {
      ordered: false,
      columns: { ...message.columns, ...thread.columns },
      instants: { ...message.instants, ...thread.instants },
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
              span.from,
            ),
          )
          // Note that the page is taken by an order of its own, which the reader's declared order matches, and one row past it says an older page stands.
          .orderBy(desc(managerChatMessage.seq))
          .limit(span.limit),
      ),
  );
}

/** The ids of the span's messages, as `messagesStatement` reads them, and, where the span carries threads' summaries, of the replies in their threads, which the asks standing on them are read by. */
function pageMessageIds(agentId: string, span: PageSpan) {
  const ids = queryBuilder
    .select({ id: managerChatMessage.id })
    .from(managerChatMessage)
    .where(and(eq(managerChatMessage.agentId, agentId), span.from))
    .orderBy(desc(managerChatMessage.seq))
    .limit(span.limit);

  if (!span.summarized) return ids;

  // Note that an ask on a reply marks its thread's summary under the message it stands in, so the replies' asks ride with the page that summarizes them.
  return queryBuilder
    .select({ id: managerChatMessage.id })
    .from(managerChatMessage)
    .where(
      and(
        eq(managerChatMessage.agentId, agentId),
        or(inArray(managerChatMessage.id, ids), inArray(managerChatMessage.threadRoot, ids)),
      ),
    );
}

/** The Inbox items standing on the span's messages, with their threads and files (`chatAskLiveStatements`), under the read's own parts. */
function asksStatements(userId: string, agentId: string, span: PageSpan) {
  const { items, messages, files } = chatAskLiveStatements(
    userId,
    agentId,
    pageMessageIds(agentId, span),
  );

  return { askItems: items, askMessages: messages, askFiles: files };
}

/** The tables a page of the chat or of a thread reads. */
const CHAT_READS = [
  managerChatMessageSync,
  managerChatReactionSync,
  agentSync,
  memberSync,
  userSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  ...SCOPE_INBOX_READS,
];

/** Admits an account that reaches the agent, a Manager. */
function admitManager({ userId, id }: { readonly userId: string; readonly id: string }) {
  return Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
    Option.isSome(agent) && agent.value.kind === AGENT_KIND.MANAGER
      ? Effect.void
      : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  );
}

export const managerChatRead = bindLiveRead(MANAGER_CHAT_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, before, paging }) => {
    const span = chatSpan(before, paging);

    return { messages: messagesStatement(userId, id, span), ...asksStatements(userId, id, span) };
  },
  admit: admitManager,
});

export const managerChatThreadRead = bindLiveRead(MANAGER_CHAT_THREAD_READ, {
  reads: CHAT_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, root, before }) => {
    const spans = threadSpans(id, root, before);

    const replies = queryBuilder
      .select({ id: managerChatMessage.id })
      .from(managerChatMessage)
      .where(and(eq(managerChatMessage.agentId, id), spans.replies.from))
      .orderBy(desc(managerChatMessage.seq))
      .limit(spans.replies.limit);

    // Note that the asks are read over the page's replies and its root alike, so the root's stands however many replies its thread holds.
    const asked: PageSpan = {
      from: or(inArray(managerChatMessage.id, replies), spans.root.from),
      limit: spans.replies.limit + 1,
      summarized: false,
    };

    return {
      messages: messagesStatement(userId, id, spans.replies),
      root: messagesStatement(userId, id, spans.root),
      ...asksStatements(userId, id, asked),
    };
  },
  admit: admitManager,
});
