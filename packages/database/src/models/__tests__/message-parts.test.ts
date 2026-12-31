import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { RUN_EVENT, TOOL_CALL_SETTLEMENT } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { MESSAGE_ROLE, UNKNOWN_ACTION_STATUS } from "@repo/wire";
import { tool } from "ai";
import { asc, eq, sql } from "drizzle-orm";
import { Effect, Fiber } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { z } from "zod";
import { Database } from "../../core/query.js";
import { messagePart } from "../../schemas/message-part.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, openRunningTurn } from "../../testing/index.js";
import { backfillMessageParts, readMessagePartDrift } from "../message-parts.js";
import { readMessageByClientId } from "../message-reads.js";
import { purgeToolResults } from "../tool-result-purge.js";
import { type ConversationTarget, storeWriter } from "../writer.js";

const TOOLS = {
  search: tool({
    inputSchema: z.object({ q: z.string() }),
    outputSchema: z.union([
      z.string(),
      z.object({ status: z.literal(UNKNOWN_ACTION_STATUS), reason: z.string() }),
    ]),
  }),
};

const SEARCH_PART = "tool-search";

const openReply = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [conversation] = yield* db
      .insert(conversations)
      .values({ userId, kind: CONVERSATION_KIND.AGENT })
      .returning({ id: conversations.id });

    const target: ConversationTarget = { userId, conversationId: conversation?.id ?? "" };
    const turnId = yield* openRunningTurn(target, [{ member: userId }]);
    const writer = yield* storeWriter({ tools: TOOLS });

    const at = { conversationId: sessionKey(target.conversationId), turnId, sequence: 0 };

    const said = (step: number, text: string) =>
      writer.consume(target, {
        ...at,
        kind: RUN_EVENT.TEXT_DRAFTED,
        step,
        text,
      });

    const stepped = (step: number) =>
      writer.consume(target, { ...at, kind: RUN_EVENT.STEP_STARTED, step });

    const called = (callId: string) =>
      writer.consume(target, {
        ...at,
        kind: RUN_EVENT.TOOL_CALL_STARTED,
        callId,
        name: "search",
        input: { q: callId },
      });

    const answered = (callId: string, output: string) =>
      writer.consume(target, {
        ...at,
        kind: RUN_EVENT.TOOL_CALL_SETTLED,
        callId,
        name: "search",
        settlement: { state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE, output },
      });

    return { target, turnId, said, stepped, called, answered };
  });

const partRows = (turnId: string) =>
  Database.use((db) =>
    db
      .select({
        place: messagePart.place,
        part: messagePart.part,
        writtenBy: sql<string>`${messagePart}.xmin::text`,
      })
      .from(messagePart)
      .innerJoin(messages, eq(messages.id, messagePart.messageId))
      .where(eq(messages.clientId, turnId))
      .orderBy(asc(messagePart.place)),
  );

const IN_STEP = { missing: 0, differing: 0 };

it.layer(getTestDB())("message part rows", (it) => {
  it.effect("a reply adds a row a part, and a tool's answer rewrites only its own row", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const reply = yield* openReply(owner);
      yield* reply.stepped(1);
      yield* reply.said(1, "Looking.");
      yield* reply.called("first");
      yield* reply.called("second");
      const before = yield* partRows(reply.turnId);

      yield* reply.answered("first", "found");
      const after = yield* partRows(reply.turnId);

      expect(after.map(({ place, part }) => [place, part.type])).toEqual([
        [0, "step-start"],
        [1, "text"],
        [2, SEARCH_PART],
        [3, SEARCH_PART],
      ]);
      expect(after[2]?.part).toMatchObject({ toolCallId: "first", output: "found" });
      expect(after.filter((row, index) => row.writtenBy !== before[index]?.writtenBy)).toEqual([
        after[2],
      ]);
      expect(yield* readMessagePartDrift).toMatchObject(IN_STEP);
    }),
  );

  it.effect("a step run again drops the rows of the words it drops", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const reply = yield* openReply(owner);
      yield* reply.stepped(1);
      yield* reply.said(1, "Looking.");
      yield* reply.called("lost");
      yield* reply.stepped(1);
      const rows = yield* partRows(reply.turnId);

      expect(rows.map(({ part }) => part.type)).toEqual(["step-start", SEARCH_PART]);
      expect(yield* readMessagePartDrift).toMatchObject(IN_STEP);
    }),
  );

  it.effect("one member's writes, purge and deletion leave another member's rows alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const other = yield* openAccount;
      const mine = yield* openReply(owner);
      const theirs = yield* openReply(other);

      for (const reply of [mine, theirs]) {
        yield* reply.stepped(1);
        yield* reply.called("call");
        yield* reply.answered("call", "private");
      }

      const before = yield* partRows(theirs.turnId);
      expect(before).toHaveLength(2);

      const writer = yield* storeWriter({ tools: TOOLS });
      yield* Effect.exit(
        writer.consume(
          { userId: owner, conversationId: theirs.target.conversationId },
          {
            kind: RUN_EVENT.TEXT_DRAFTED,
            conversationId: sessionKey(theirs.target.conversationId),
            turnId: theirs.turnId,
            step: 1,
            text: "Not mine.",
            sequence: 0,
          },
        ),
      );
      yield* purgeToolResults(owner, {
        partTypes: [SEARCH_PART],
        purgedPart: () => ({ type: SEARCH_PART, toolCallId: "call", output: "Deleted." }),
        sessionMarks: [],
        workspaceId: undefined,
      });
      expect((yield* partRows(mine.turnId))[1]?.part).toMatchObject({ output: "Deleted." });

      yield* Database.use((db) =>
        db.delete(conversations).where(eq(conversations.id, mine.target.conversationId)),
      );
      expect(yield* partRows(mine.turnId)).toEqual([]);
      expect(yield* partRows(theirs.turnId)).toEqual(before);
    }),
  );

  it.effect(
    "the backfill fills messages from before the rows, and a write to one fills it whole",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const { target } = yield* openReply(owner);
        const old = [randomUUID(), randomUUID()];
        const parts = ["One.", "Two.", "Three."].map((text) => ({ type: "text" as const, text }));

        yield* Database.use((db) =>
          db.insert(messages).values(
            old.map((clientId, index) => ({
              ...target,
              seq: 1000 + index,
              clientId,
              role: MESSAGE_ROLE.ASSISTANT,
              parts,
              placedAt: new Date(0),
            })),
          ),
        );
        yield* client`delete from message_part where message_id in (select id from messages where client_id = ${old[0]} or client_id = ${old[1]})`;
        expect(yield* readMessagePartDrift).toMatchObject({ missing: 2, differing: 0 });

        const grown = [...parts, { type: "text" as const, text: "Four." }];
        yield* Database.use((db) =>
          db
            .update(messages)
            .set({ parts: grown })
            .where(eq(messages.clientId, old[1] ?? "")),
        );
        expect((yield* partRows(old[1] ?? "")).map(({ part }) => part)).toEqual(grown);

        const filling = yield* Effect.forkChild(backfillMessageParts);
        yield* TestClock.adjust("1 minute");
        yield* Fiber.join(filling);
        expect((yield* partRows(old[0] ?? "")).map(({ part }) => part)).toEqual(parts);
        expect(yield* readMessagePartDrift).toMatchObject(IN_STEP);

        yield* client`delete from message_part where place = 1 and message_id in (select id from messages where client_id = ${old[0]})`;
        expect(yield* readMessagePartDrift).toMatchObject({ missing: 0, differing: 1 });
      }),
  );

  it.effect("a write of the whole reply leaves its rows as written, over rows written alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const { target } = yield* openReply(owner);
      const text = (words: string) => ({ type: "text" as const, text: words });
      const opening = [text("One."), text("Two.")];

      const wholeWritten = (id: string, parts: (typeof messages.$inferInsert)["parts"]) =>
        Database.use((db) => db.update(messages).set({ parts }).where(eq(messages.id, id)));

      const partWritten = (messageId: string, place: number, words: string) =>
        Database.use((db) =>
          db
            .insert(messagePart)
            .values({ messageId, place, part: text(words) })
            .onConflictDoUpdate({
              target: [messagePart.messageId, messagePart.place],
              set: { part: text(words) },
            }),
        );

      const cases = [
        {
          place: 2,
          words: "Three.",
          whole: [...opening, text("Three."), text("Four.")],
        },
        { place: 2, words: "Three.", whole: opening },
        { place: 1, words: "Changed.", whole: opening },
        { place: 1, words: "Changed.", whole: [text("One.")] },
      ] as const;

      for (const [index, { place, words, whole }] of cases.entries()) {
        const clientId = randomUUID();

        const [message] = yield* Database.use((db) =>
          db
            .insert(messages)
            .values({
              ...target,
              seq: 1000 + index,
              clientId,
              role: MESSAGE_ROLE.ASSISTANT,
              parts: opening,
              placedAt: new Date(0),
            })
            .returning({ id: messages.id }),
        );

        const id = message?.id ?? "";
        yield* partWritten(id, place, words);
        yield* wholeWritten(id, [...whole]);
        expect((yield* partRows(clientId)).map(({ part }) => part)).toEqual(whole);

        yield* partWritten(id, whole.length, "Last.");
        expect((yield* partRows(clientId)).map(({ part }) => part)).toEqual([
          ...whole,
          text("Last."),
        ]);
      }
    }),
  );

  it.effect("a message reads from its rows, in the order its parts were written", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { target, turnId, stepped, called, answered } = yield* openReply(owner);
      const calls = Array.from({ length: 12 }, (_, index) => `call-${index}`);

      yield* stepped(1);

      for (const call of calls) {
        yield* called(call);
        yield* answered(call, `Answer ${call}`);
      }

      yield* client`alter table messages disable trigger message_part_mirror`;
      yield* client`update messages set parts = '[]'::jsonb where client_id = ${turnId}`;
      yield* client`alter table messages enable trigger message_part_mirror`;

      const read = yield* readMessageByClientId(owner, target.conversationId, TOOLS, turnId);
      const parts = read.ok ? (read.value[0]?.message.parts ?? []) : [];
      expect(parts.slice(1)).toMatchObject(
        calls.map((toolCallId) => ({ toolCallId, output: `Answer ${toolCallId}` })),
      );
    }),
  );
});
