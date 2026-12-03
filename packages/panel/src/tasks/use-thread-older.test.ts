import assert from "node:assert/strict";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "@repo/features/inbox-wire";
import { test } from "vitest";
import { threadWithOlder } from "./use-thread-older.js";

/** A message of a thread said at `createdAt`, its id naming the instant. */
function said(createdAt: number): InboxMessage {
  return {
    id: `00000000-0000-4000-8000-${String(createdAt).padStart(12, "0")}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: `Said at ${createdAt}`,
    createdAt,
  };
}

test("an older page lands between a thread's first message and those drawn after it, moving none of them", () => {
  const drawn = [said(1), said(10), said(11), said(12)];
  // Note that the page reaches the thread's first message, which the thread already draws.
  const page = [said(1), said(5), said(6)];

  assert.deepEqual(
    threadWithOlder(drawn, page).map((message) => message.createdAt),
    [1, 5, 6, 10, 11, 12],
  );
});
