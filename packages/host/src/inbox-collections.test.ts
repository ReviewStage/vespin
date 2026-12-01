import assert from "node:assert/strict";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { Predicate } from "effect";
import { test } from "vitest";
import { INBOX_CHANGE, INBOX_ITEM, type PlacedInboxItem } from "./inbox-collections.js";

const ITEM: PlacedInboxItem = {
  id: "5e2d7c3a-1b4f-4e6a-8c9d-0f1e2d3c4b5a",
  agentId: "0b7c2f4e-3a1d-4c5e-9f8a-6d7e8f9a0b1c",
  key: "push-access",
  revision: 2,
  version: INBOX_WIRE_VERSION,
  title: "Push to the release branch?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1_000,
  updatedAt: 2_000,
  unread: true,
  taskId: "8f3e2a1b-4c5d-4e6f-9a0b-1c2d3e4f5a6b",
};

/** The item as a reminder change draws it over `item`. */
function reminded(item: PlacedInboxItem, until: number | null): PlacedInboxItem | undefined {
  const drawn = INBOX_ITEM.drawn({ kind: INBOX_CHANGE.REMINDED, itemId: item.id, until }, item);

  return Predicate.isObjectOrArray(drawn) ? drawn : undefined;
}

test("a reminder draws the item put away at once and leaves it unread, and canceling one draws the item as it stood before, with no reminder come due", () => {
  const asleep = reminded(ITEM, 9_000);
  assert.deepEqual(asleep, { ...ITEM, remindAt: 9_000 });
  assert.deepEqual(asleep === undefined ? undefined : reminded(asleep, null), ITEM);
  assert.equal(reminded(ITEM, null), undefined, "canceling no reminder changes nothing");
});

test("a cancel naming when the reminder it saw came due draws nothing over a reminder set again since, and cancels the one it saw", () => {
  const cancelSeen = (item: PlacedInboxItem) => {
    const drawn = INBOX_ITEM.drawn(
      { kind: INBOX_CHANGE.REMINDED, itemId: item.id, until: null, dueAt: 9_000 },
      item,
    );

    return Predicate.isObjectOrArray(drawn) ? drawn : undefined;
  };

  assert.deepEqual(
    [cancelSeen({ ...ITEM, remindAt: 20_000 }), cancelSeen({ ...ITEM, remindAt: 9_000 })],
    [undefined, ITEM],
  );
});

test("a reminder moved to another message of the item's thread at the same instant draws it there, and one set on the item as a whole draws no message", () => {
  const drawnOn = (item: PlacedInboxItem, messageId: string | undefined) => {
    const drawn = INBOX_ITEM.drawn(
      { kind: INBOX_CHANGE.REMINDED, itemId: item.id, until: 9_000, messageId },
      item,
    );

    return Predicate.isObjectOrArray(drawn) ? drawn : undefined;
  };

  const onFirst = drawnOn(ITEM, "message-1");
  const moved = onFirst === undefined ? undefined : drawnOn(onFirst, "message-2");

  assert.deepEqual(
    [moved, moved === undefined ? undefined : drawnOn(moved, undefined)],
    [
      { ...ITEM, remindAt: 9_000, remindMessageId: "message-2" },
      { ...ITEM, remindAt: 9_000 },
    ],
  );
});
