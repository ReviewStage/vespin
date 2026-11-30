/**
 * manager-chat-rows.ts -- a Manager chat message's columns as a live read selects them: its fields, its instants, and its reactions as lists of one length.
 *
 * Every live read that delivers a chat message's row (`MANAGER_CHAT_READ`,
 * `MANAGER_THREADS_READ`) selects it through these, over the message table
 * under its own name, so each row reads alike wherever it is delivered.
 * Each message carries its reactions as lists of one length, each kind
 * given, 👍 and 👎 first and the rest as first given, how many gave it,
 * whether the account did, and its emoji as the reaction was kept; a build
 * before any kind was read is given 👍 and 👎 alone, as each read binds
 * from the build asking (`reactionsLiveParam`). Who gave each kind beside
 * the account comes in two lists of one length of their own, each giver's
 * kind and name: a member by their account's name, the Manager by its
 * title, the first `MANAGER_CHAT_REACTION_NAMES` of a kind in the order they
 * gave it. Note that a member's new name is read when the chat is next
 * woken, since an account's row names no Manager's topic. Note that each is an `array(...)` of a grouped
 * read rather than a JSON aggregate, which Postgres marks only stable, and a
 * live statement calls immutable functions alone.
 */

import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import {
  MANAGER_CHAT_REACTION,
  MANAGER_CHAT_REACTION_NAMES,
  type ManagerChatAttachment,
} from "@repo/features/manager-chat-live";
import { sql } from "drizzle-orm";
import { REACTIONS_LIVE } from "../agents/reaction-emoji.js";

/** The kinds of reaction offered first, in the order a message carries them first, written into the statement as SQL, which an order takes no array parameter for. */
const REACTION_ORDER = sql`array[${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
)}]`;

/** The kinds of reaction offered first, as a list the statement narrows an older build's reactions to (`REACTIONS_LIVE.OFFERED`). */
const OFFERED_KINDS = sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
);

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
  reactions: string,
) {
  // Note that a build before any kind was read is answered with 👍 and 👎 alone, since one kind it cannot read drops the whole message.
  const kinds = kindsRead(reactions);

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
        ${kinds}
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

/** The reactions the build asking reads, as a condition on a reaction's kind: every kind, or 👍 and 👎 alone. */
function kindsRead(reactions: string) {
  return reactions === REACTIONS_LIVE.EVERY
    ? sql``
    : sql`and ${managerChatReaction.kind} in (${OFFERED_KINDS})`;
}

/**
 * One list of the message's givers beside the account, a giver's `field` at
 * each place: the kind they gave, or their name, a member's account's or the
 * Manager's title, empty where the Manager has none; the first
 * `MANAGER_CHAT_REACTION_NAMES` of each kind, in the order they gave it, so
 * the two lists line up.
 */
function reactorListOf(
  userId: string,
  field: (typeof REACTOR_LIST)[keyof typeof REACTOR_LIST],
  reactions: string,
) {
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
        ${kindsRead(reactions)}
    ) as giver
    where giver.place <= ${sql.raw(String(MANAGER_CHAT_REACTION_NAMES))}
    order by giver.kind, giver.place
  )`;
}

/** A message's columns and instants as its row declares them, the account's own reactions marked, and the reactions the build asking reads (`liveRowsStatement`). */
export function managerChatMessageColumns(userId: string, reactions: string) {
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
      reactionKinds: reactionListOf<string>(userId, REACTION_LIST.KINDS, reactions),
      reactionCounts: reactionListOf<number>(userId, REACTION_LIST.COUNTS, reactions),
      reactionsReacted: reactionListOf<boolean>(userId, REACTION_LIST.REACTED, reactions),
      reactionEmoji: reactionListOf<string>(userId, REACTION_LIST.EMOJI, reactions),
      reactorKinds: reactorListOf(userId, REACTOR_LIST.KINDS, reactions),
      reactorNames: reactorListOf(userId, REACTOR_LIST.NAMES, reactions),
    },
    instants: { createdAt: managerChatMessage.createdAt, editedAt: managerChatMessage.editedAt },
  } as const;
}
