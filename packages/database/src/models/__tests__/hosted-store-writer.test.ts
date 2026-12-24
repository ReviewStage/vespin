import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callStartMetadata } from "@repo/features/call-start-wire";
import {
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  type RunEvent,
  type RunEventBody,
  type RunStatus,
  type RunTurnOrigin,
  TOOL_CALL_SETTLEMENT,
  type ToolCallSettlement,
  TURN_TRIGGER,
  type TurnFailure,
  type TurnTrigger,
  toolPartType,
  UI_PART_STATE,
  UI_PART_TYPE,
} from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import {
  ACTION_RESULT_STATUS,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  UNKNOWN_ACTION_STATUS,
  type UnparsedWireValue,
  type UserMessageMetadata,
} from "@repo/wire";
import {
  COMPACTED_PART,
  CONNECTION_LOST_PART,
  CONNECTION_LOST_PROVIDER,
  GOAL_EVENT,
  GOAL_PART,
  TOOL_PART_STATE,
  USAGE_LIMIT_AGENT,
  USAGE_LIMIT_PART,
} from "@repo/wire/ui-messages";
import { type ToolSet, tool, type UIMessage } from "ai";
import { eq } from "drizzle-orm";
import { Result, Schema } from "effect";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";
import { Database } from "../../core/query.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND, type ConversationKind } from "../../storage-vocabulary.js";
import {
  insertConversation,
  openHostedStoreTestDatabase,
  readMessagesByConversationTyped,
} from "../../testing/index.js";
import { EpochMillisColumnSchema } from "../columns.js";
import { deleteConversations } from "../conversation-delete.js";
import {
  type ConversationTarget,
  STORE_WRITE_EFFECT,
  STORE_WRITE_REFUSAL,
  type StoreWriteResult,
  storeWriter,
} from "../writer.js";

const NOW = 1_800_000_000_000;

type ToolRefusalStatus = Extract<
  ToolCallSettlement,
  { readonly state: typeof TOOL_CALL_SETTLEMENT.OUTPUT_ERROR }
>["status"];

const database = await openHostedStoreTestDatabase({ at: NOW });

afterAll(() => database.close());

const UNKNOWN_OUTCOME = z.object({
  status: z.literal(UNKNOWN_ACTION_STATUS),
  reason: z.string(),
});

const TOOLS: ToolSet = {
  read_transcript: tool({
    description: "Reads the tail of an observed session's transcript.",
    inputSchema: z.object({ providerId: z.string(), providerSessionId: z.string() }),
    outputSchema: z.union([z.object({ lines: z.array(z.string()) }), UNKNOWN_OUTCOME]),
  }),
  announce: tool({
    description: "Says a briefing aloud.",
    inputSchema: z.object({ text: z.string() }),
    outputSchema: z.object({ status: z.string() }),
  }),
  send_session_message: tool({
    description: "Sends a message to an observed session.",
    inputSchema: z.object({
      providerId: z.string(),
      providerSessionId: z.string(),
      text: z.string(),
    }),
    outputSchema: z.object({
      status: z.enum([
        ACTION_RESULT_STATUS.ACCEPTED,
        UNKNOWN_ACTION_STATUS,
        ACTION_RESULT_STATUS.REJECTED,
      ]),
      reason: z.string().optional(),
    }),
  }),
};

const TRANSCRIPT_INPUT = { providerId: "example", providerSessionId: "s-1" };
const TRANSCRIPT_OUTPUT = { lines: ["user: fixture ask", "assistant: fixture reply"] };

const TYPED_ASK: UserMessageMetadata = {
  channel: MESSAGE_CHANNEL.TYPED,
};

const writer = await database.run(storeWriter({ tools: TOOLS }));

async function conversation(
  kind: ConversationKind = CONVERSATION_KIND.MAIN,
): Promise<ConversationTarget> {
  const userId = await database.createUser();
  const conversationId = await insertConversation(database.run, { userId, kind });

  return { userId, conversationId };
}

class Stream {
  readonly turnId = randomUUID();
  #sequence = 0;

  event(body: RunEventBody): RunEvent {
    this.#sequence += 1;

    return {
      ...body,
      conversationId: sessionKey("main"),
      turnId: this.turnId,
      sequence: this.#sequence,
    };
  }

  started(origin: RunTurnOrigin, trigger: TurnTrigger, at = NOW): RunEvent {
    return this.event({ kind: RUN_EVENT.TURN_STARTED, origin, trigger, at });
  }

  words(id: string, text: string, metadata: UserMessageMetadata): RunEvent {
    return this.event({
      kind: RUN_EVENT.MESSAGE_COMPLETED,
      message: {
        id,
        role: MESSAGE_ROLE.USER,
        metadata,
        parts: [{ type: UI_PART_TYPE.TEXT, text, state: UI_PART_STATE.DONE }],
      },
    });
  }

  step(step: number): RunEvent {
    return this.event({ kind: RUN_EVENT.STEP_STARTED, step });
  }

  toolCall(callId: string, name: string, input: UnparsedWireValue): RunEvent {
    return this.event({ kind: RUN_EVENT.TOOL_CALL_STARTED, callId, name, input, at: NOW });
  }

  toolAnswered(callId: string, name: string, output: UnparsedWireValue): RunEvent {
    return this.event({
      kind: RUN_EVENT.TOOL_CALL_SETTLED,
      callId,
      name,
      settlement: { state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE, output },
    });
  }

  toolFailed(callId: string, name: string, errorText: string, status: ToolRefusalStatus): RunEvent {
    return this.event({
      kind: RUN_EVENT.TOOL_CALL_SETTLED,
      callId,
      name,
      settlement: {
        state: TOOL_CALL_SETTLEMENT.OUTPUT_ERROR,
        output: { status, reason: errorText },
        errorText,
        status,
      },
    });
  }

  reasoning(itemId: string, summary: string): RunEvent {
    return this.event({
      kind: RUN_EVENT.REASONING_COMPLETED,
      summary,
      item: { type: "reasoning", id: itemId, encrypted_content: "b3BhcXVl" },
    });
  }

  answered(id: string, parts: UIMessage["parts"]): RunEvent {
    return this.event({
      kind: RUN_EVENT.MESSAGE_COMPLETED,
      message: {
        id,
        role: MESSAGE_ROLE.ASSISTANT,
        metadata: { author: MESSAGE_AUTHOR.MODEL },
        parts,
      },
    });
  }

  ended(
    status: RunStatus,
    options: {
      failure?: TurnFailure;
      failureDetail?: string;
      responseIds?: readonly string[];
      at?: number;
    } = {},
  ): RunEvent {
    return this.event({
      kind: RUN_EVENT.TURN_ENDED,
      status,
      ...(options.failure !== undefined ? { failure: options.failure } : undefined),
      ...(options.failureDetail !== undefined
        ? { failureDetail: options.failureDetail }
        : undefined),
      usage: { inputTokens: 120, outputTokens: 30, cachedInputTokens: 40, reasoningTokens: 10 },
      responseIds: options.responseIds ?? [],
      at: options.at ?? NOW + 1_000,
    });
  }
}

async function feed(
  target: ConversationTarget,
  stream: readonly RunEvent[],
): Promise<readonly StoreWriteResult[]> {
  const results: StoreWriteResult[] = [];

  for (const event of stream) results.push(await database.run(writer.consume(target, event)));

  return results;
}

function effects(results: readonly StoreWriteResult[]): readonly string[] {
  return results.map((result) =>
    Result.isSuccess(result) ? result.success : result.failure.refusal,
  );
}

async function storedMessages(target: ConversationTarget) {
  return readMessagesByConversationTyped(database.run, target.conversationId);
}

const CountersRowSchema = Schema.Struct({ message: EpochMillisColumnSchema });

async function counters(target: ConversationTarget) {
  const [row] = await database.run(
    Database.use((db) =>
      db
        .select({ message: conversations.nextMessageSeq })
        .from(conversations)
        .where(eq(conversations.id, target.conversationId)),
    ),
  );

  return row === undefined ? undefined : Schema.decodeUnknownSync(CountersRowSchema)(row);
}

type Part = UIMessage["parts"][number];

const answeredCall = (callId: string): Part => ({
  type: toolPartType("read_transcript"),
  toolCallId: callId,
  state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
  input: TRANSCRIPT_INPUT,
  output: TRANSCRIPT_OUTPUT,
});

const REPLY_PARTS: UIMessage["parts"] = [
  {
    type: UI_PART_TYPE.REASONING,
    id: "rs_1",
    text: "Read the tail first.",
    state: UI_PART_STATE.DONE,
    providerMetadata: { openai: { itemId: "rs_1", reasoningEncryptedContent: "b3BhcXVl" } },
  },
  answeredCall("call_1"),
  { type: UI_PART_TYPE.TEXT, text: "It is waiting on a permission.", state: UI_PART_STATE.DONE },
];

function developerTurn(stream: Stream, askId: string, replyId: string): readonly RunEvent[] {
  return [
    stream.started(RUN_TURN_ORIGIN.TYPED, TURN_TRIGGER.ASK),
    stream.words(askId, "What is the fixture session doing?", TYPED_ASK),
    stream.toolCall("call_1", "read_transcript", TRANSCRIPT_INPUT),
    stream.toolAnswered("call_1", "read_transcript", TRANSCRIPT_OUTPUT),
    stream.reasoning("rs_1", "Read the tail first."),
    stream.answered(replyId, REPLY_PARTS),
    stream.ended(RUN_STATUS.SUCCEEDED, { responseIds: ["resp_1", "resp_2"] }),
  ];
}

test("every event delivered twice, and the whole stream replayed, writes one row each and moves no sequence", async () => {
  const target = await conversation();
  const stream = new Stream();
  const turn = developerTurn(stream, randomUUID(), randomUUID());
  const first: StoreWriteResult[] = [];
  const second: StoreWriteResult[] = [];

  for (const event of turn) {
    first.push(await database.run(writer.consume(target, event)));
    second.push(await database.run(writer.consume(target, event)));
  }

  assert.equal(
    first.every(
      (result) => Result.isSuccess(result) && result.success === STORE_WRITE_EFFECT.WRITTEN,
    ),
    true,
  );
  assert.deepEqual(
    effects(second),
    turn.map(() => STORE_WRITE_EFFECT.REPEATED),
  );
  const replayed = await feed(target, turn);
  assert.deepEqual(
    effects(replayed),
    turn.map(() => STORE_WRITE_EFFECT.REPEATED),
  );
  const rows = await storedMessages(target);
  assert.deepEqual(
    rows.map((row) => row.seq),
    [1, 2],
  );
  assert.deepEqual(await counters(target), { message: 3 });
});

test("each notice is kept once as its own part, and a finished turn refuses a new one", async () => {
  const target = await conversation();
  const stream = new Stream();
  const usageLimit = { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: NOW };
  const connectionLost = { provider: CONNECTION_LOST_PROVIDER.ANTHROPIC, restoredAt: null };
  const compacted = { tokensBefore: 1_000 };

  const goal = {
    event: GOAL_EVENT.SET,
    condition: "The tests pass.",
    reason: null,
    turns: null,
    tokens: null,
    tokenBudget: null,
  };

  const bodies: readonly RunEventBody[] = [
    { kind: RUN_EVENT.USAGE_LIMIT_REACHED, notice: usageLimit },
    { kind: RUN_EVENT.CONNECTION_LOST, notice: connectionLost },
    { kind: RUN_EVENT.COMPACTED, notice: compacted },
    { kind: RUN_EVENT.GOAL, notice: goal },
  ];

  await feed(target, [stream.started(RUN_TURN_ORIGIN.TYPED, TURN_TRIGGER.ASK)]);
  const notices = bodies.map((body) => stream.event(body));

  expect(effects(await feed(target, notices))).toEqual(
    notices.map(() => STORE_WRITE_EFFECT.WRITTEN),
  );
  expect(effects(await feed(target, notices))).toEqual(
    notices.map(() => STORE_WRITE_EFFECT.REPEATED),
  );

  await feed(target, [stream.ended(RUN_STATUS.SUCCEEDED)]);

  expect((await storedMessages(target)).map((row) => row.parts)).toEqual([
    [
      { type: USAGE_LIMIT_PART, id: "2", data: usageLimit },
      { type: CONNECTION_LOST_PART, id: "3", data: connectionLost },
      { type: COMPACTED_PART, id: "4", data: compacted },
      { type: GOAL_PART, id: "5", data: goal },
    ],
  ]);
  expect(effects(await feed(target, notices))).toEqual(
    notices.map(() => STORE_WRITE_EFFECT.REPEATED),
  );
  expect(
    effects(
      await feed(
        target,
        bodies.map((body) => stream.event(body)),
      ),
    ),
  ).toEqual(bodies.map(() => STORE_WRITE_REFUSAL.FINISHED));
});

test("a deleted conversation is written by nothing, like one that never was", async () => {
  const target = await conversation();
  await database.run(deleteConversations([target.conversationId]));
  const stream = new Stream();

  const started = await database.run(
    writer.consume(target, stream.started(RUN_TURN_ORIGIN.TYPED, TURN_TRIGGER.ASK)),
  );

  assert.deepEqual(started, Result.fail({ refusal: STORE_WRITE_REFUSAL.NO_CONVERSATION }));
  const queued = await database.run(writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED }));
  assert.deepEqual(queued, Result.fail({ refusal: STORE_WRITE_REFUSAL.NO_CONVERSATION }));
});

test("a call keeps when it started while it runs, and drops it once it settles", async () => {
  const target = await conversation();
  const stream = new Stream();
  const partsNow = async () => (await storedMessages(target)).map((row) => row.parts);

  await feed(target, [
    stream.started(RUN_TURN_ORIGIN.TYPED, TURN_TRIGGER.ASK),
    stream.toolCall("call_1", "read_transcript", TRANSCRIPT_INPUT),
  ]);

  expect(await partsNow()).toEqual([
    [
      {
        type: toolPartType("read_transcript"),
        toolCallId: "call_1",
        state: TOOL_PART_STATE.INPUT_AVAILABLE,
        input: TRANSCRIPT_INPUT,
        callProviderMetadata: callStartMetadata(NOW),
      },
    ],
  ]);

  await feed(target, [stream.toolAnswered("call_1", "read_transcript", TRANSCRIPT_OUTPUT)]);
  expect(await partsNow()).toEqual([[answeredCall("call_1")]]);
});
