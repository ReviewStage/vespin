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
 * from the build asking (`reactionsLiveParam`). Note that each is an `array(...)` of a grouped
 * read rather than a JSON aggregate, which Postgres marks only stable, and a
 * live statement calls immutable functions alone.
 */

import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import {
  MANAGER_CHAT_REACTION,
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
  const kinds =
    reactions === REACTIONS_LIVE.EVERY
      ? sql``
      : sql`and ${managerChatReaction.kind} in (${OFFERED_KINDS})`;

  return sql<Value[]>`array(
    select ${sql.identifier(field)}
    from (
      select
        ${managerChatReaction.kind} as kind,
        count(*)::int as count,
        coalesce(bool_or(${managerChatReaction.reactorUserId} = ${userId}), false) as reacted,
        coalesce(min(${managerChatReaction.emoji}), '') as emoji,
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
    },
    instants: { createdAt: managerChatMessage.createdAt, editedAt: managerChatMessage.editedAt },
  } as const;
}
