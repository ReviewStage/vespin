import { randomUUID } from "node:crypto";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { messages, turns } from "../schemas/storage.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";

export type TestLineSender =
  | { readonly member: string }
  | { readonly automation: string; readonly automationId?: string }
  | { readonly agent: string };

let written = 0;

function senderColumns(sender: TestLineSender) {
  if ("member" in sender) return { sender: MESSAGE_SENDER.MEMBER, senderUserId: sender.member };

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
        parts: [{ type: "text", text: "Look over what changed today." }],
        metadata: { channel: MESSAGE_CHANNEL.TYPED },
        placedAt: startedAt,
        finishedAt: startedAt,
        ...senderColumns(sender),
      });
    }

    return turn.id;
  });
