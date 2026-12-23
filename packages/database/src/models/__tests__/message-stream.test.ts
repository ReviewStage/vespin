import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUN_EVENT, RUN_STATUS } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { MESSAGE_AUTHOR, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Result } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { conversations, messageStream, messages, turns } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import { listMessagesPast, readMessageById } from "../message-reads.js";
import { replaceHeld, SCRUBBED_STORE } from "../transcript-secret-scrub-store.js";
import { storeWriter } from "../writer.js";

const STREAMED_AT = 5;

const words = (text: string) => ({ type: "text", text, state: "done" }) as const;

const openStreamedMessage = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const conversationId = randomUUID();
  const turnId = randomUUID();
  const messageId = randomUUID();

  yield* db.insert(conversations).values({
    id: conversationId,
    userId,
    kind: CONVERSATION_KIND.AGENT,
    journalRevision: STREAMED_AT,
    nextMessageSeq: 2,
  });

  yield* db.insert(turns).values({
    id: turnId,
    userId,
    conversationId,
    origin: TURN_ORIGIN.TYPED,
    status: TURN_STATUS.RUNNING,
  });

  yield* db.insert(messages).values({
    id: messageId,
    userId,
    conversationId,
    turnId,
    seq: 1,
    clientId: turnId,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [],
    metadata: { author: MESSAGE_AUTHOR.MODEL },
    placedAt: new Date(0),
  });

  yield* db.insert(messageStream).values({
    messageId,
    conversationId,
    parts: [words("so far")],
    revision: STREAMED_AT,
  });

  return { userId, conversationId, turnId, messageId };
});

type Streamed = Effect.Success<typeof openStreamedMessage>;

const stored = ({ messageId }: Streamed) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ parts: messages.parts })
      .from(messages)
      .where(eq(messages.id, messageId));

    const streams = yield* db
      .select({ parts: messageStream.parts })
      .from(messageStream)
      .where(eq(messageStream.messageId, messageId));

    return { landed: row?.parts, streamed: streams.map((stream) => stream.parts) };
  });

const past = (userId: string, { conversationId }: Streamed, revision: number) =>
  Effect.map(listMessagesPast(userId, conversationId, {}, { seq: 1, revision }), ({ read }) =>
    read.ok
      ? read.value.map((row) => ({ parts: row.message.parts, revision: row.revision }))
      : read,
  );

it.layer(getTestDB())("a message's stream", (it) => {
  it.effect(
    "is read over its message's row, past the reader's revision, by its account alone",
    () =>
      Effect.gen(function* () {
        const opened = yield* openStreamedMessage;
        const stranger = yield* openAccount;
        const { userId, conversationId, messageId } = opened;

        expect(yield* past(userId, opened, STREAMED_AT - 1)).toEqual([
          { parts: [words("so far")], revision: STREAMED_AT },
        ]);
        expect(yield* past(userId, opened, STREAMED_AT)).toEqual([]);
        expect(yield* past(stranger, opened, 0)).toEqual([]);

        const read = yield* readMessageById(userId, conversationId, {}, messageId);
        expect(read.ok && read.value.map((row) => row.message.parts)).toEqual([[words("so far")]]);
      }),
  );

  it.effect("lands in its message's row as its turn ends, and leaves no stream", () =>
    Effect.gen(function* () {
      const opened = yield* openStreamedMessage;
      const { userId, conversationId, turnId } = opened;
      const writer = yield* storeWriter({ tools: {} });

      const ended = yield* writer.consume(
        { userId, conversationId },
        {
          kind: RUN_EVENT.TURN_ENDED,
          conversationId: sessionKey(conversationId),
          turnId,
          sequence: 1,
          status: RUN_STATUS.FAILED,
          responseIds: [],
          at: 1_000,
        },
      );

      expect(Result.isSuccess(ended)).toBe(true);
      expect(yield* stored(opened)).toEqual({ landed: [words("so far")], streamed: [] });
      expect(yield* past(userId, opened, STREAMED_AT)).toEqual([
        { parts: [words("so far")], revision: STREAMED_AT + 1 },
      ]);
    }),
  );

  it.effect("takes each streamed write, its message's row untouched until the turn ends", () =>
    Effect.gen(function* () {
      const opened = yield* openStreamedMessage;
      const { userId, conversationId, turnId } = opened;
      const writer = yield* storeWriter({ tools: {} });
      const target = { userId, conversationId };
      const event = { conversationId: sessionKey(conversationId), turnId, sequence: 1 };
      const step = { type: "step-start" } as const;

      yield* writer.consume(target, { ...event, kind: RUN_EVENT.STEP_STARTED, step: 1 });

      for (const text of ["Read", "Reading on"]) {
        yield* writer.consume(target, { ...event, kind: RUN_EVENT.TEXT_DRAFTED, step: 1, text });
        expect(yield* stored(opened)).toEqual({
          landed: [],
          streamed: [[words("so far"), step, words(text)]],
        });
      }

      expect(yield* past(userId, opened, STREAMED_AT)).toEqual([
        { parts: [words("so far"), step, words("Reading on")], revision: STREAMED_AT + 3 },
      ]);
    }),
  );

  it.effect("is replaced whole by a scrub of what it holds, and kept by one of older words", () =>
    Effect.gen(function* () {
      const opened = yield* openStreamedMessage;
      const { conversationId, messageId: id } = opened;

      const scrub = (text: string) =>
        replaceHeld(SCRUBBED_STORE.MESSAGES, { id, conversationId, content: [words(text)] }, [
          words("[redacted]"),
        ]);

      expect(yield* scrub("older")).toBe(false);
      expect(yield* stored(opened)).toEqual({ landed: [], streamed: [[words("so far")]] });
      expect(yield* scrub("so far")).toBe(true);
      expect(yield* stored(opened)).toEqual({ landed: [words("[redacted]")], streamed: [] });
    }),
  );
});
