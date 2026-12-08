import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
} from "../../testing/index.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";

const MIGRATION = "20261208224322_chat_ask_on_chat_row";

const MOVES = ["INSERT INTO", "UPDATE", "DELETE FROM"];

const ASKED_AT = new Date("2026-12-07T12:00:00Z");

const INBOX_WORDS =
  "Here's the icon for sign-off.\n\n![The icon](https://vespin.dev/acme/agent/a/inbox/i/files/f)";

const ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Approve the icon" }, { label: "Request changes" }],
  status: INBOX_ASK_STATUS.OPEN,
};

const moved = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  const moving = statements.filter((statement) => MOVES.some((move) => statement.startsWith(move)));

  yield* Effect.forEach(moving, (statement) => sql.unsafe(statement), { discard: true });
});

const askedTwice = (userId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const agent = yield* openManagerAgent(userId);
    const chatId = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(userId, {
      agentId: agent.id,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Here's the icon for sign-off.",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: ASKED_AT,
    });

    const [item] = yield* sql<{ readonly id: string }>`insert into inbox_item
      (user_id, organization_id, agent_id, key, revision, version, title, needs_reply, status, posted_at, updated_at)
      values (${userId}, ${agent.organizationId}, ${agent.id}, ${chatId}, 1, 1, 'App icon: sign off?', true, ${INBOX_STATUS.OPEN}, ${ASKED_AT}, ${ASKED_AT})
      returning id`;

    assert.ok(item !== undefined);

    const [twin] = yield* sql<{ readonly id: string }>`insert into inbox_message
      (item_id, author, text, ask, addressee_id, created_at)
      values (${item.id}, ${INBOX_MESSAGE_AUTHOR.AGENT}, ${INBOX_WORDS}, ${JSON.stringify(ASK)}::jsonb, ${userId}, ${ASKED_AT})
      returning id`;

    assert.ok(twin !== undefined);
    yield* sql`update inbox_item set open_ask_message_id = ${twin.id} where id = ${item.id}`;

    yield* sql`insert into attachment
      (organization_id, user_id, inbox_item_id, inbox_message_id, kind, name, position, content_type, byte_count, blob_key, created_at)
      values (${agent.organizationId}, ${userId}, ${item.id}, ${twin.id}, 'message', 'icon.png', 0, 'image/png', 3, 'attachments/icon', ${ASKED_AT})`;

    const [answer] = yield* sql<{ readonly id: string }>`insert into inbox_message
      (item_id, author, user_id, text, answers, created_at)
      values (${item.id}, ${INBOX_MESSAGE_AUTHOR.MEMBER}, ${userId}, '', ${JSON.stringify({ ask: twin.id, reply: INBOX_REPLY.CHOSE, choices: ["Approve the icon"] })}::jsonb, ${ASKED_AT})
      returning id`;

    assert.ok(answer !== undefined);

    yield* sql`insert into later_item (user_id, subject_kind, message_id, saved_at)
      values (${userId}, 'message', ${twin.id}, ${ASKED_AT})`;
    yield* sql`insert into manager_chat_reaction
      (agent_id, inbox_message_id, reactor_kind, reactor_user_id, kind, emoji, created_at)
      values (${agent.id}, ${twin.id}, ${MANAGER_CHAT_AUTHOR.PERSON}, ${userId}, 'thumbs-up', '👍', ${ASKED_AT})`;
    yield* sql`insert into inbox_item_read (item_id, user_id, remind_at, remind_message_id)
      values (${item.id}, ${userId}, ${ASKED_AT}, ${twin.id})`;

    return { agentId: agent.id, chatId, itemId: item.id, twinId: twin.id, answerId: answer.id };
  });

const standingOf = (asked: Effect.Success<ReturnType<typeof askedTwice>>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql<{
      readonly id: string;
      readonly chatId: string | null;
      readonly asks: boolean;
      readonly addressed: boolean;
      readonly itemText: string | null;
    }>`select id, chat_id as "chatId", ask is not null as asks, addressee_id is not null as addressed, item_text as "itemText"
      from inbox_message where item_id = ${asked.itemId} and author = ${INBOX_MESSAGE_AUTHOR.AGENT}`;

    const [row] = rows;
    assert.ok(row !== undefined);

    const [pointers] = yield* sql<{
      readonly openAsk: string | null;
      readonly answered: string | null;
      readonly file: string | null;
      readonly later: string | null;
      readonly reaction: string | null;
      readonly reactionChat: string | null;
      readonly reminded: string | null;
      readonly alias: string | null;
    }>`select
      (select open_ask_message_id from inbox_item where id = ${asked.itemId}) as "openAsk",
      (select answers ->> 'ask' from inbox_message where id = ${asked.answerId}) as answered,
      (select inbox_message_id from attachment where inbox_item_id = ${asked.itemId}) as file,
      (select message_id from later_item where message_id in (${asked.twinId}, ${row.id})) as later,
      (select inbox_message_id from manager_chat_reaction where agent_id = ${asked.agentId}) as reaction,
      (select message_id from manager_chat_reaction where agent_id = ${asked.agentId}) as "reactionChat",
      (select remind_message_id from inbox_item_read where item_id = ${asked.itemId}) as reminded,
      (select message_id from inbox_message_alias where twin_id = ${asked.twinId}) as alias`;

    return { rows, pointers };
  });

it.layer(getTestDB())("keeping a Manager's chat ask on its chat row", (it) => {
  it.effect(
    "moves the twin's ask, files, answer, Later, reaction and reminder onto the chat row, records the twin's id, deletes the twin, and changes nothing more when run again",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const asked = yield* askedTwice(owner);

        yield* moved;
        const once = yield* standingOf(asked);
        yield* moved;
        const twice = yield* standingOf(asked);

        const [row] = once.rows;
        assert.ok(row !== undefined);
        assert.deepEqual(once.rows, [
          { id: row.id, chatId: asked.chatId, asks: true, addressed: true, itemText: INBOX_WORDS },
        ]);
        assert.deepEqual(once.pointers, {
          openAsk: row.id,
          answered: row.id,
          file: row.id,
          later: row.id,
          reaction: row.id,
          reactionChat: asked.chatId,
          reminded: row.id,
          alias: row.id,
        });
        assert.deepEqual(twice, once);
      }),
  );

  it.effect("leaves a coding agent's ask, which no chat message asks, where it stands", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const sql = yield* SqlClient.SqlClient;
      const asked = yield* askedTwice(owner);
      yield* sql`delete from inbox_message where agent_id = ${asked.agentId} and chat_id = ${asked.chatId}`;

      yield* moved;

      const [standing] = yield* sql<{
        readonly openAsk: string | null;
      }>`select open_ask_message_id as "openAsk" from inbox_item where id = ${asked.itemId}`;

      assert.equal(standing?.openAsk, asked.twinId);
    }),
  );
});
