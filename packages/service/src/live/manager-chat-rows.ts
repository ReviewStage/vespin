/**
 * manager-chat-rows.ts -- a Manager chat message's columns as a live read selects them: its fields, its instants, and its reactions as lists of one length.
 *
 * Every live read that delivers a chat message's row (`MANAGER_CHAT_READ`,
 * `MANAGER_THREADS_READ`) selects it through these, over the message table
 * under its own name, so each row reads alike wherever it is delivered.
 * Each message carries its reactions as lists of one length, each kind
 * given in `MANAGER_CHAT_REACTION`'s order, how many gave it, whether the
 * account did, and its emoji. Note that each is an `array(...)` of a grouped
 * read rather than a JSON aggregate, which Postgres marks only stable, and a
 * live statement calls immutable functions alone.
 */

import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import {
  MANAGER_CHAT_REACTION,
  type ManagerChatAttachment,
  type ManagerChatReaction,
} from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_REACTION_FACES } from "@repo/features/manager-chat-view";
import { sql } from "drizzle-orm";

/** The kinds of reaction in the order a message carries them, written into the statement as SQL, which an order takes no array parameter for. */
const REACTION_ORDER = sql`array[${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map((kind) => sql.raw(`'${kind}'`)),
  sql`, `,
)}]`;

/** Each kind's emoji, written into the statement as SQL, a kind the service takes as `kind` reads. */
const REACTION_EMOJI = sql`case ${managerChatReaction.kind} ${sql.join(
  Object.values(MANAGER_CHAT_REACTION).map(
    (kind) =>
      sql`when ${sql.raw(`'${kind}'`)} then ${sql.raw(`'${MANAGER_CHAT_REACTION_FACES[kind].emoji}'`)}`,
  ),
  sql` `,
)} else '' end`;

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
 * kind's emoji, each in `REACTION_ORDER`, so the lists line up; none given is an empty
 * list. Note that each is an `array(...)` of a grouped read rather than a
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
        ${REACTION_EMOJI} as emoji
      from ${managerChatReaction}
      where ${managerChatReaction.agentId} = ${managerChatMessage.agentId}
        and ${managerChatReaction.messageId} = ${managerChatMessage.id}
      group by ${managerChatReaction.kind}
    ) as given
    order by array_position(${REACTION_ORDER}, given.kind)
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
      reactionKinds: reactionListOf<ManagerChatReaction>(userId, REACTION_LIST.KINDS),
      reactionCounts: reactionListOf<number>(userId, REACTION_LIST.COUNTS),
      reactionsReacted: reactionListOf<boolean>(userId, REACTION_LIST.REACTED),
      reactionEmoji: reactionListOf<string>(userId, REACTION_LIST.EMOJI),
    },
    instants: { createdAt: managerChatMessage.createdAt, editedAt: managerChatMessage.editedAt },
  } as const;
}
