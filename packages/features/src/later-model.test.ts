import assert from "node:assert/strict";
import { LATER_SUBJECT } from "@repo/wire/later";
import { test } from "vitest";
import {
  isDue,
  LATER_FILTER,
  type LaterFilter,
  laterList,
  laterMessagePlace,
  laterShown,
  nextDueAt,
} from "./later-model.js";
import { LINK_DESTINATION } from "./link-grammar.js";

const NOW = Date.UTC(2026, 11, 8, 14, 0);
const HOUR = 60 * 60 * 1000;

const ITEMS = [
  { name: "saved first", savedAt: NOW - 9 * HOUR, remindAt: null, completedAt: null },
  { name: "due an hour ago", savedAt: NOW - 8 * HOUR, remindAt: NOW - HOUR, completedAt: null },
  { name: "due now", savedAt: NOW - 7 * HOUR, remindAt: NOW, completedAt: null },
  {
    name: "tomorrow, older",
    savedAt: NOW - 6 * HOUR,
    remindAt: NOW + 24 * HOUR,
    completedAt: null,
  },
  { name: "in an hour", savedAt: NOW - 5 * HOUR, remindAt: NOW + HOUR, completedAt: null },
  {
    name: "tomorrow, newer",
    savedAt: NOW - 4 * HOUR,
    remindAt: NOW + 24 * HOUR,
    completedAt: null,
  },
  { name: "saved last", savedAt: NOW - 3 * HOUR, remindAt: null, completedAt: null },
  { name: "done", savedAt: NOW - 2 * HOUR, remindAt: NOW - 2 * HOUR, completedAt: NOW - HOUR },
];

function namesIn(filter: LaterFilter) {
  return laterList(ITEMS, filter, NOW).items.map((item) => item.name);
}

test("each filter holds its items by due time, then the latest saved first, and counts all four", () => {
  assert.deepEqual(laterList(ITEMS, LATER_FILTER.UPCOMING, NOW).counts, {
    [LATER_FILTER.OVERDUE]: 2,
    [LATER_FILTER.UPCOMING]: 3,
    [LATER_FILTER.NO_REMINDER]: 2,
    [LATER_FILTER.COMPLETED]: 1,
  });

  assert.deepEqual(namesIn(LATER_FILTER.OVERDUE), ["due an hour ago", "due now"]);
  assert.deepEqual(namesIn(LATER_FILTER.UPCOMING), [
    "in an hour",
    "tomorrow, newer",
    "tomorrow, older",
  ]);
  assert.deepEqual(namesIn(LATER_FILTER.NO_REMINDER), ["saved last", "saved first"]);
  assert.deepEqual(namesIn(LATER_FILTER.COMPLETED), ["done"]);
});

test("a reminder is due from its own minute until it is completed, and the next due time is the earliest one still ahead", () => {
  const [, dueEarlier, dueNow, , inAnHour, , savedLast, done] = ITEMS;

  assert.deepEqual(
    [dueEarlier, dueNow, inAnHour, savedLast, done].map((item) => item && isDue(item, NOW)),
    [true, true, false, false, false],
  );
  assert.equal(nextDueAt(ITEMS, NOW), NOW + HOUR);
  assert.equal(nextDueAt(ITEMS, NOW + 25 * HOUR), undefined);
});

test("with no filter the open items show, due first, then upcoming, then saved, and never a completed one", () => {
  assert.deepEqual(
    laterShown(ITEMS, undefined, NOW).map((item) => item.name),
    [
      "due an hour ago",
      "due now",
      "in an hour",
      "tomorrow, newer",
      "tomorrow, older",
      "saved last",
      "saved first",
    ],
  );
});

test("a saved message on an Inbox item opens at that message by the item alone, so the link finds its workspace", () => {
  const subject = {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: "m1",
    agentId: "a1",
    chatId: null,
    threadRoot: null,
    itemId: "i1",
    taskId: "t1",
    title: null,
    authorUserId: null,
    authorName: null,
    preview: "Ship it?",
    sentAt: NOW,
  } as const;

  assert.deepEqual(laterMessagePlace(subject), {
    kind: LINK_DESTINATION.INBOX_ITEM,
    itemId: "i1",
    messageId: "m1",
  });
});
