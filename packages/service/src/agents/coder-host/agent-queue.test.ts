import assert from "node:assert/strict";
import type { QueuedMessageRow } from "@repo/database/models/agent-queue-store";
import { test } from "vitest";
import { wireQueue } from "./agent-queue.js";

/**
 * agent-queue.test.ts -- a queue as every reader of it reads it leaves out
 * a Manager's kickoff held while its first launch boots, which is the
 * service's own and no one's to read, edit, or delete.
 */

/** A queued message no send has claimed, under the key it went under. */
function queued(id: string, sendKey: string): QueuedMessageRow {
  return {
    id,
    userId: "user-ada",
    text: id,
    attachments: [],
    editing: false,
    claimedAt: undefined,
    sendKey,
    line: undefined,
  };
}

test("a Manager's kickoff waiting while its first launch boots is left out of its queue, and a member's line behind it is not", () => {
  const queue = wireQueue(
    {
      messages: [queued("kickoff", "manager-intro"), queued("first words", "key-1")],
      paused: undefined,
      revision: 2,
    },
    new Date(0),
  );

  assert.deepEqual(
    queue.messages.map((message) => message.text),
    ["first words"],
  );
});
