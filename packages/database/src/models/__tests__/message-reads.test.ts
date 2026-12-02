import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB } from "../../testing/index.js";
import {
  listMessagesBefore,
  listMessagesFrom,
  listMessagesPast,
  messageCursorNow,
  readMessageById,
} from "../message-reads.js";

/**
 * Where a reader of a conversation stands once it has every row, and whether
 * a subagent's session under a conversation still runs, and which turn a
 * tool call's Stop stands on by its key, over a real dialect.
 *
 * Synthetic accounts, conversations, and rows throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openConversation = (userId: string, parentConversationId?: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    yield* db.insert(conversations).values({
      id,
      userId,
      kind:
        parentConversationId === undefined ? CONVERSATION_KIND.OBSERVED : CONVERSATION_KIND.CHILD,
      ...(parentConversationId === undefined ? undefined : { parentConversationId }),
    });

    return id;
  });

/** A developer's line no turn owns, written at `at` where given. */
const writeLine = (userId: string, conversationId: string, seq: number, at = new Date()) =>
  Database.use((db) =>
    db.insert(messages).values({
      userId,
      conversationId,
      seq,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: `Line ${seq}` }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      createdAt: at,
      placedAt: at,
    }),
  );

it.layer(getTestDB())("a conversation's reader", (it) => {
  it.effect(
    "a reader at the cursor now has every row, so a read past it answers only what lands after; another account's conversation is the start",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const conversation = yield* openConversation(owner);
        assert.equal((yield* messageCursorNow(owner, conversation)).seq, 0);
        yield* writeLine(owner, conversation, 1);
        yield* writeLine(owner, conversation, 2);

        const now = yield* messageCursorNow(owner, conversation);
        assert.equal(now.seq, 2);
        assert.equal((yield* listMessagesPast(owner, conversation, {}, now)).cursor.seq, 2);
        yield* writeLine(owner, conversation, 3);
        assert.equal((yield* listMessagesPast(owner, conversation, {}, now)).cursor.seq, 3);
        assert.deepEqual(yield* messageCursorNow(other, conversation), { seq: 0, revision: 0 });
      }),
  );

  it.effect(
    "a read back from the end answers the newest rows below the sequence asked, and a read on from a place the oldest at or above it, oldest first, and none of another account's conversation",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const conversation = yield* openConversation(owner);

        for (const seq of [1, 2, 3, 4, 5]) yield* writeLine(owner, conversation, seq);

        const seqsOf = (read: Effect.Success<ReturnType<typeof listMessagesBefore>>) =>
          read.ok ? read.value.map((record) => record.seq) : assert.fail("the page read");

        assert.deepEqual(
          seqsOf(yield* listMessagesBefore(owner, conversation, {}, Number.MAX_SAFE_INTEGER, 2)),
          [4, 5],
        );
        assert.deepEqual(seqsOf(yield* listMessagesBefore(owner, conversation, {}, 4, 2)), [2, 3]);
        assert.deepEqual(seqsOf(yield* listMessagesBefore(owner, conversation, {}, 2, 2)), [1]);
        assert.deepEqual(
          seqsOf(yield* listMessagesBefore(other, conversation, {}, Number.MAX_SAFE_INTEGER, 2)),
          [],
        );
        // A read on from a place answers the oldest rows at or above it, oldest first.
        assert.deepEqual(seqsOf(yield* listMessagesFrom(owner, conversation, {}, 2, 2)), [2, 3]);
        assert.deepEqual(seqsOf(yield* listMessagesFrom(owner, conversation, {}, 5, 2)), [5]);
        assert.deepEqual(seqsOf(yield* listMessagesFrom(other, conversation, {}, 0, 2)), []);
      }),
  );

  it.effect(
    "a message is read by its id, and not in another conversation or another account's",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const conversation = yield* openConversation(owner);
        const elsewhere = yield* openConversation(owner);
        yield* writeLine(owner, conversation, 1);
        yield* writeLine(owner, conversation, 2);
        const read = yield* listMessagesPast(owner, conversation, {}, { seq: 0, revision: 0 });
        const second = read.read.ok ? read.read.value[1] : assert.fail("the page read");
        assert.ok(second !== undefined);

        const partsOf = (page: Effect.Success<ReturnType<typeof readMessageById>>) =>
          page.ok ? page.value.map((record) => record.message.parts) : assert.fail("the row read");

        assert.deepEqual(partsOf(yield* readMessageById(owner, conversation, {}, second.id)), [
          [{ type: "text", text: "Line 2" }],
        ]);
        assert.deepEqual(partsOf(yield* readMessageById(owner, elsewhere, {}, second.id)), []);
        assert.deepEqual(partsOf(yield* readMessageById(other, conversation, {}, second.id)), []);
      }),
  );
});
