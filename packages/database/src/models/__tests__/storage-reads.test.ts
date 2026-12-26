import assert from "node:assert/strict";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { type ToolSet, tool } from "ai";
import { afterAll, test } from "vitest";
import { z } from "zod";
import {
  insertConversation,
  insertMessage,
  insertTurn,
  openHostedStoreTestDatabase,
} from "../../testing/index.js";
import {
  listRecentMessages,
  type MessageListRead,
  readMessageByClientId,
  type StoredMessageRecord,
  turnsNamed,
} from "../message-reads.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const TOOLS: ToolSet = {
  read_transcript: tool({
    description: "Reads the tail of an observed session's transcript.",
    inputSchema: z.object({ provider_id: z.string(), provider_session_id: z.string() }),
    outputSchema: z.object({ lines: z.array(z.string()) }),
  }),
};

function readRecords(read: MessageListRead): readonly StoredMessageRecord[] {
  assert.equal(read.ok, true);

  return read.ok ? read.value : [];
}

async function populateMain(userId: string): Promise<{ main: string; turn: string }> {
  const main = await insertConversation(database.run, { userId });

  const turn = await insertTurn(database.run, {
    userId,
    conversationId: main,
    origin: TURN_ORIGIN.TYPED,
    status: TURN_STATUS.SETTLED,
  });

  for (const seq of [1, 2, 3]) {
    await insertMessage(database.run, {
      userId,
      conversationId: main,
      seq,
      turnId: turn,
      clientId: `client-${seq}`,
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: `ask ${seq}` }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
    });
  }

  return { main, turn };
}

async function everyRead(userId: string, conversationId: string, rows: { readonly turn: string }) {
  const recordIds = (read: MessageListRead) => readRecords(read).map((record) => record.id);

  return {
    byClientId: recordIds(
      await database.run(readMessageByClientId(userId, conversationId, TOOLS, "client-1")),
    ),
    recent: recordIds(await database.run(listRecentMessages(userId, conversationId, TOOLS, 10))),
    turns: (await database.run(turnsNamed(userId, [rows.turn]))).map((turn) => turn.id),
  };
}

test("one account's rows are never read under another's id", async () => {
  const userId = await database.createUser();
  const other = await database.createUser();
  const rows = await populateMain(userId);
  await populateMain(other);

  assert.deepEqual(await everyRead(other, rows.main, rows), {
    byClientId: [],
    recent: [],
    turns: [],
  });
});
