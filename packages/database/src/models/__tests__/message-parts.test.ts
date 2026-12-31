import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { RUN_EVENT, TOOL_CALL_SETTLEMENT } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { isRecord, MESSAGE_CHANNEL, MESSAGE_ROLE, UNKNOWN_ACTION_STATUS } from "@repo/wire";
import { tool } from "ai";
import { asc, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { z } from "zod";
import { Database } from "../../core/query.js";
import { messagePart } from "../../schemas/message-part.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { getTestDB, insertMessageRows, openAccount, openRunningTurn } from "../../testing/index.js";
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

    const typed = (id: string, text: string) =>
      writer.consume(target, {
        ...at,
        kind: RUN_EVENT.MESSAGE_COMPLETED,
        message: {
          id,
          role: MESSAGE_ROLE.USER,
          metadata: { channel: MESSAGE_CHANNEL.TYPED },
          parts: [{ type: "text", text }],
        },
      });

    return { target, turnId, typed, said, stepped, called, answered };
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
    }),
  );

  it.effect("a step run again drops the rows of the words it drops", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const reply = yield* openReply(owner);
      yield* reply.stepped(1);
      yield* reply.called("earlier");
      yield* reply.stepped(2);
      yield* reply.said(2, "Looking.");
      yield* reply.called("lost");
      yield* reply.stepped(2);
      const rows = yield* partRows(reply.turnId);

      expect(rows.map(({ part }) => part.type)).toEqual([
        "step-start",
        SEARCH_PART,
        "step-start",
        SEARCH_PART,
      ]);
      expect(rows[1]?.part).toEqual({
        type: SEARCH_PART,
        toolCallId: "earlier",
        state: "input-available",
        input: { q: "earlier" },
      });
      expect(rows[3]?.part).toMatchObject({
        toolCallId: "lost",
        input: { q: "lost" },
        output: { status: UNKNOWN_ACTION_STATUS },
      });
    }),
  );

  it.effect("words of an earlier step take their place before the step after it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const reply = yield* openReply(owner);
      yield* reply.stepped(1);
      yield* reply.called("first");
      yield* reply.stepped(2);
      yield* reply.called("second");
      yield* reply.said(1, "Late.");
      yield* reply.said(1, "Late words.");
      const rows = yield* partRows(reply.turnId);

      expect(rows.map(({ place }) => place)).toEqual([0, 1, 2, 3, 4]);
      expect(rows.map(({ part }) => part)).toMatchObject([
        { type: "step-start" },
        { toolCallId: "first", input: { q: "first" } },
        { type: "text", text: "Late words." },
        { type: "step-start" },
        { toolCallId: "second", input: { q: "second" } },
      ]);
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

  it.effect("a line, a reply and a purge write only rows, never the old column", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const reply = yield* openReply(owner);
      const lineId = randomUUID();
      yield* reply.typed(lineId, "Find it.");
      yield* reply.stepped(1);
      yield* reply.called("call");
      yield* reply.answered("call", "private");
      yield* purgeToolResults(owner, {
        partTypes: [SEARCH_PART],
        purgedPart: (part) =>
          isRecord(part) && part.type === SEARCH_PART
            ? { type: SEARCH_PART, toolCallId: "call", output: "Deleted." }
            : undefined,
        sessionMarks: [],
        workspaceId: undefined,
      });

      expect((yield* partRows(lineId)).map(({ part }) => part)).toMatchObject([
        { type: "text", text: "Find it." },
      ]);
      expect((yield* partRows(reply.turnId)).map(({ part }) => part)).toMatchObject([
        { type: "step-start" },
        { type: SEARCH_PART, output: "Deleted." },
      ]);
      expect(
        yield* client`select distinct parts from messages where conversation_id = ${reply.target.conversationId}`,
      ).toEqual([{ parts: [] }]);
    }),
  );

  it.effect(
    "a deployment that still writes the old column leaves its rows as written, over rows written alone",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const { target } = yield* openReply(owner);
        const text = (words: string) => ({ type: "text" as const, text: words });
        const opening = [text("One."), text("Two.")];

        const wholeWritten = (id: string, parts: readonly ReturnType<typeof text>[]) =>
          client`update messages set parts = ${JSON.stringify(parts)}::jsonb where id = ${id}`;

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

          const [message] = yield* insertMessageRows({
            ...target,
            seq: 1000 + index,
            clientId,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: opening,
            placedAt: new Date(0),
          });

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
      const owner = yield* openAccount;
      const { target, turnId, stepped, called, answered } = yield* openReply(owner);
      const calls = Array.from({ length: 12 }, (_, index) => `call-${index}`);

      yield* stepped(1);

      for (const call of calls) {
        yield* called(call);
        yield* answered(call, `Answer ${call}`);
      }

      const read = yield* readMessageByClientId(owner, target.conversationId, TOOLS, turnId);
      const parts = read.ok ? (read.value[0]?.message.parts ?? []) : [];
      expect(parts.slice(1)).toMatchObject(
        calls.map((toolCallId) => ({ toolCallId, output: `Answer ${toolCallId}` })),
      );
    }),
  );
});
