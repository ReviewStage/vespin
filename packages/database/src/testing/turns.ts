import { randomUUID } from "node:crypto";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { STEP_START_PART } from "@repo/features/turn-run";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messages, turns } from "../schemas/storage.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";

export type TestLineSender =
  | { readonly member: string }
  | { readonly slack: string }
  | { readonly automation: string; readonly automationId?: string }
  | { readonly agent: string };

export interface TestChatLine {
  readonly member: string;
  readonly chatId: string;
  readonly turnId: string | null;
  readonly afterStep?: number;
}

const TEST_LINE_WORDS = "Look over what changed today.";

let written = 0;

function senderColumns(sender: TestLineSender) {
  if ("member" in sender) return { sender: MESSAGE_SENDER.MEMBER, senderUserId: sender.member };

  if ("slack" in sender) return { sender: MESSAGE_SENDER.SLACK, senderName: sender.slack };

  if ("agent" in sender) {
    return { sender: MESSAGE_SENDER.AGENT, senderName: "Reporter", senderAgentId: sender.agent };
  }

  return {
    sender: MESSAGE_SENDER.AUTOMATION,
    senderName: sender.automation,
    senderAutomationId: sender.automationId ?? null,
  };
}

export const openRunningTurn = (
  target: { readonly userId: string; readonly conversationId: string },
  senders: readonly TestLineSender[],
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const startedAt = new Date(written * 1_000);

    const [turn] = yield* db
      .insert(turns)
      .values({
        ...target,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.RUNNING,
        queuedAt: startedAt,
        startedAt,
      })
      .returning({ id: turns.id });

    if (turn === undefined) return yield* Effect.die("the turn was not written");

    for (const sender of senders) {
      written += 1;

      yield* db.insert(messages).values({
        ...target,
        seq: written,
        turnId: turn.id,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: TEST_LINE_WORDS }],
        metadata: { channel: MESSAGE_CHANNEL.TYPED },
        placedAt: startedAt,
        finishedAt: startedAt,
        ...senderColumns(sender),
      });
    }

    return turn.id;
  });

export const openMemberLine = (target: {
  readonly userId: string;
  readonly conversationId: string;
}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const id = randomUUID();
    yield* db.insert(messages).values({
      id,
      ...target,
      seq: written,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: TEST_LINE_WORDS }],
      placedAt: new Date(written * 1_000),
      ...senderColumns({ member: target.userId }),
    });

    return id;
  });

export const takeChatLine = (
  manager: { readonly id: string; readonly userId: string; readonly conversationId: string },
  line: TestChatLine,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const at = new Date(written * 1_000);

    const [taken] = yield* db
      .insert(messages)
      .values({
        userId: manager.userId,
        conversationId: manager.conversationId,
        seq: written,
        turnId: line.turnId,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: TEST_LINE_WORDS }],
        metadata: { channel: MESSAGE_CHANNEL.TYPED },
        placedAt: at,
        finishedAt: at,
        takenAfterStep: line.afterStep ?? null,
        ...senderColumns({ member: line.member }),
      })
      .returning({ id: messages.id });

    if (taken === undefined) return yield* Effect.die("the line was not written");

    yield* db.insert(inboxMessage).values({
      agentId: manager.id,
      chatId: line.chatId,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: line.member,
      authorName: "Ada Lovelace",
      text: TEST_LINE_WORDS,
      clientKey: randomUUID(),
      turnId: line.turnId,
      lineId: taken.id,
      createdAt: at,
    });
  });

export const beginTurnSteps = (
  target: { readonly userId: string; readonly conversationId: string },
  turnId: string,
  steps: number,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const at = new Date(written * 1_000);

    yield* db.insert(messages).values({
      ...target,
      seq: written,
      turnId,
      clientId: turnId,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: Array.from({ length: steps }, () => STEP_START_PART),
      placedAt: at,
    });
  });

export const takeRelayedLine = (
  target: { readonly userId: string; readonly conversationId: string },
  line: {
    readonly sender: string;
    readonly turnId: string | null;
    readonly origins: readonly string[];
  },
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const at = new Date(written * 1_000);

    yield* db.insert(messages).values({
      ...target,
      seq: written,
      turnId: line.turnId,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: TEST_LINE_WORDS }],
      metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE, origins: line.origins },
      placedAt: at,
      finishedAt: at,
      ...senderColumns({ agent: line.sender }),
    });
  });

export const takeAutomationLine = (
  target: { readonly userId: string; readonly conversationId: string },
  line: {
    readonly automation: string;
    readonly automationId?: string;
    readonly turnId: string | null;
    readonly origins: readonly string[];
  },
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    written += 1;
    const at = new Date(written * 1_000);

    yield* db.insert(messages).values({
      ...target,
      seq: written,
      turnId: line.turnId,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: TEST_LINE_WORDS }],
      metadata: { channel: MESSAGE_CHANNEL.AUTOMATION, origins: line.origins },
      placedAt: at,
      finishedAt: at,
      ...senderColumns({
        automation: line.automation,
        ...(line.automationId === undefined ? undefined : { automationId: line.automationId }),
      }),
    });
  });
