/**
 * manager-chat-rows.ts -- a Manager chat message's columns as a live read selects them: its fields, its instants, and its reactions as lists of one length.
 *
 * Every live read that delivers a chat message's row (`MANAGER_CHAT_READ`,
 * `MANAGER_CHAT_THREAD_READ`, `MANAGER_THREADS_READ`) selects it through these, over the message table
 * under its own name, so each row reads alike wherever it is delivered.
 * Each message carries its reactions as lists of one length, each kind
 * given, 👍 and 👎 first and the rest as first given, how many gave it,
 * whether the account did, and its emoji as the reaction was kept. Who
 * gave each kind beside the account comes in two lists of one length of
 * their own, each giver's kind and name: a member by their account's name,
 * the Manager by its title, the first `MANAGER_CHAT_REACTION_NAMES` of a
 * kind in the order they gave it. Note that a member's new name is read
 * when the chat is next woken, since an account's row names no Manager's
 * topic. Note that each is an `array(...)` of a grouped
 * read rather than a JSON aggregate, which Postgres marks only stable, and a
 * live statement calls immutable functions alone.
 */

import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_REACTION_NAMES,
  MANAGER_CHAT_THREAD_REPLIERS,
  type ManagerChatAttachment,
  type ManagerChatAuthor,
} from "@repo/features/manager-chat-live";
import { sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

/** The kinds of reaction offered first, in the order a message carries them first, written into the statement as SQL, which an order takes no array parameter for. */
const REACTION_ORDER = sql`array[${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
)}]`;

/** The lists a message's reactions are delivered in, by the column of its grouped read each takes. */
const REACTION_LIST = {
  KINDS: "kind",
  COUNTS: "count",
  REACTED: "reacted",
  EMOJI: "emoji",
} as const;

/**
 * One list of the message's reactions, a kind's `field` at each place:
 * the kinds given, how many gave each, whether the account did, or each
 * kind's emoji, each in `withReaction`'s order, 👍 and 👎 first in
 * `REACTION_ORDER` and every other kind after them as it was first given,
 * so the lists line up; none given is an empty list. Note that each is an `array(...)` of a grouped read rather than a
 * JSON aggregate, which Postgres marks only stable.
 */
function reactionListOf<Value>(
  userId: string,
  field: (typeof REACTION_LIST)[keyof typeof REACTION_LIST],
) {
  return sql<Value[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        ${managerChatReaction.kind} as kind,
        count(*)::int as count,
        coalesce(bool_or(${managerChatReaction.reactorUserId} = ${userId}), false) as reacted,
        min(${managerChatReaction.emoji}) as emoji,
        min(${managerChatReaction.createdAt}) as given_at
      from ${managerChatReaction}
      where ${managerChatReaction.agentId} = ${managerChatMessage.agentId}
        and ${managerChatReaction.messageId} = ${managerChatMessage.id}
      group by ${managerChatReaction.kind}
    ) as given
    order by array_position(${REACTION_ORDER}, given.kind), given.given_at, given.kind
  )`;
}

/** The lists a message's givers are delivered in, by the column of its read each takes. */
const REACTOR_LIST = {
  KINDS: "kind",
  NAMES: "name",
} as const;

/**
 * One list of the message's givers beside the account, a giver's `field` at
 * each place: the kind they gave, or their name, a member's account's or the
 * Manager's title, empty where the Manager has none; the first
 * `MANAGER_CHAT_REACTION_NAMES` of each kind, in the order they gave it, so
 * the two lists line up.
 */
function reactorListOf(userId: string, field: (typeof REACTOR_LIST)[keyof typeof REACTOR_LIST]) {
  return sql<string[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        ${managerChatReaction.kind} as kind,
        coalesce(${user.name}, ${agentTable.title}, '') as name,
        row_number() over (
          partition by ${managerChatReaction.kind}
          order by ${managerChatReaction.createdAt}, ${managerChatReaction.reactorUserId} nulls first
        ) as place
      from ${managerChatReaction}
      left join ${user} on ${user.id} = ${managerChatReaction.reactorUserId}
      left join ${agentTable} on ${agentTable.id} = ${managerChatReaction.agentId}
        and ${managerChatReaction.reactorUserId} is null
      where ${managerChatReaction.agentId} = ${managerChatMessage.agentId}
        and ${managerChatReaction.messageId} = ${managerChatMessage.id}
        and ${managerChatReaction.reactorUserId} is distinct from ${userId}
    ) as giver
    where giver.place <= ${sql.raw(String(MANAGER_CHAT_REACTION_NAMES))}
    order by giver.kind, giver.place
  )`;
}

/** A message's columns and instants as its row declares them, the account's own reactions marked (`liveRowsStatement`). */
export function managerChatMessageColumns(userId: string) {
  return {
    columns: {
      id: managerChatMessage.id,
      // Note that `seq` is a `bigint`, which Postgres answers as text, so it is read as a number.
      seq: sql<number>`(${managerChatMessage.seq})::float8`,
      clientKey: managerChatMessage.clientKey,
      authorKind: managerChatMessage.authorKind,
      authorUserId: managerChatMessage.authorUserId,
      authorName: managerChatMessage.authorName,
      text: managerChatMessage.text,
      attachments: sql<readonly ManagerChatAttachment[]>`${managerChatMessage.attachments}`,
      threadRoot: managerChatMessage.threadRoot,
      broadcast: managerChatMessage.broadcast,
      turnId: sql<string | null>`${managerChatMessage.turnId}`,
      lineId: sql<string | null>`${managerChatMessage.lineId}`,
      inboxMessageId: sql<string | null>`${managerChatMessage.inboxMessageId}`,
      reactionKinds: reactionListOf<string>(userId, REACTION_LIST.KINDS),
      reactionCounts: reactionListOf<number>(userId, REACTION_LIST.COUNTS),
      reactionsReacted: reactionListOf<boolean>(userId, REACTION_LIST.REACTED),
      reactionEmoji: reactionListOf<string>(userId, REACTION_LIST.EMOJI),
      reactorKinds: reactorListOf(userId, REACTOR_LIST.KINDS),
      reactorNames: reactorListOf(userId, REACTOR_LIST.NAMES),
    },
    instants: { createdAt: managerChatMessage.createdAt, editedAt: managerChatMessage.editedAt },
  } as const;
}

/** The replies of a message's thread, as its summary reads them beside the message itself, under the name its columns are read by. */
const reply = alias(managerChatMessage, "reply");

/** The replies' table under that name, as a statement written in SQL reads it. */
const REPLIES = sql`${managerChatMessage} as ${sql.identifier("reply")}`;

/** The lists a thread's repliers are delivered in, by the column of its grouped read each takes. */
const REPLIER_LIST = {
  KINDS: "kind",
  USER_IDS: "user_id",
  NAMES: "name",
  FIRST_ATS: "first_at",
} as const;

/**
 * One list of the repliers in the message's thread, a replier's `field` at
 * each place: the kind they wrote as, their account, when they first replied
 * in epoch milliseconds, or the name they last
 * wrote under, the Manager once whatever it was titled and each person once, the
 * first `MANAGER_CHAT_THREAD_REPLIERS` in the order they first replied, so
 * the three lists line up. It reads the `(agent_id, thread_root)` index.
 */
function replierListOf<Value>(field: (typeof REPLIER_LIST)[keyof typeof REPLIER_LIST]) {
  return sql<Value[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        min(${reply.authorKind}) as kind,
        min(${reply.authorUserId}) as user_id,
        (array_agg(${reply.authorName} order by ${reply.seq} desc))[1] as name,
        min(${reply.seq}) as first,
        floor(extract(epoch from (min(${reply.createdAt}) at time zone 'UTC')) * 1000)::float8 as first_at
      from ${REPLIES}
      where ${reply.agentId} = ${managerChatMessage.agentId}
        and ${reply.threadRoot} = ${managerChatMessage.id}
      group by case
        when ${reply.authorKind} = ${MANAGER_CHAT_AUTHOR.AGENT} then ''
        else coalesce(${reply.authorUserId}, ${reply.authorName})
      end
      order by first
      limit ${sql.raw(String(MANAGER_CHAT_THREAD_REPLIERS))}
    ) as replier
    order by replier.first
  )`;
}

/**
 * A message's thread summary as its row declares it
 * (`ManagerChatThreadSummary`): how many replied in its thread, when last,
 * and who, where the page carries one (`summarized`), as the chat's own
 * messages paged by them do, and null on every other.
 */
export function managerChatThreadColumns(summarized: boolean) {
  if (!summarized) {
    return {
      columns: {
        replyCount: sql<number | null>`null::int`,
        replierKinds: sql<ManagerChatAuthor[] | null>`null::text[]`,
        replierUserIds: sql<(string | null)[] | null>`null::text[]`,
        replierNames: sql<string[] | null>`null::text[]`,
        replierFirstAts: sql<number[] | null>`null::float8[]`,
        askedReplyIds: sql<string[] | null>`null::text[]`,
      },
      instants: { lastReplyAt: sql<Date | null>`null::timestamptz` },
    } as const;
  }

  return {
    columns: {
      replyCount: sql<number | null>`(
        select count(*)::int from ${REPLIES}
        where ${reply.agentId} = ${managerChatMessage.agentId}
          and ${reply.threadRoot} = ${managerChatMessage.id}
      )`,
      replierKinds: replierListOf<ManagerChatAuthor>(REPLIER_LIST.KINDS),
      replierUserIds: replierListOf<string | null>(REPLIER_LIST.USER_IDS),
      replierNames: replierListOf<string>(REPLIER_LIST.NAMES),
      replierFirstAts: replierListOf<number>(REPLIER_LIST.FIRST_ATS),
      // Note that an ask on a reply is keyed by the reply, which this page does not carry, so the replies an ask stands on are named under their root.
      askedReplyIds: sql<string[]>`array(
        select ${reply.id} from ${REPLIES}
        where ${reply.agentId} = ${managerChatMessage.agentId}
          and ${reply.threadRoot} = ${managerChatMessage.id}
          and exists (
            select 1 from ${inboxItem}
            where ${inboxItem.agentId} = ${reply.agentId} and ${inboxItem.key} = ${reply.id}
          )
        order by ${reply.seq}
      )`,
    },
    instants: {
      lastReplyAt: sql<Date | null>`(
        select max(${reply.createdAt}) from ${REPLIES}
        where ${reply.agentId} = ${managerChatMessage.agentId}
          and ${reply.threadRoot} = ${managerChatMessage.id}
      )`,
    },
  } as const;
}
