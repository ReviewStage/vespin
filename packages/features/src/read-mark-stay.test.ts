import { expect, test } from "vitest";
import { READ_MARK, type ReadMark } from "./read-mark.js";
import { readMarkStay, returnedChatStay, unreadHolds } from "./read-mark-stay.js";

test("a task's agents moving while its page stays open marks it seen, and only that move", () => {
  const sent: { id: string; readMark: ReadMark }[] = [];
  const stay = readMarkStay((id, readMark) => sent.push({ id, readMark }));

  stay.open("task-1");
  stay.moved("task-1", 1_000);
  stay.moved("task-1", 2_000);
  stay.moved("task-1", 2_000);

  expect(sent).toEqual([
    { id: "task-1", readMark: READ_MARK.READ },
    { id: "task-1", readMark: READ_MARK.SEEN },
  ]);
});

test("a Manager chat that left the screen marks nothing as messages land until it is back, then reads them", () => {
  const sent: { id: string; readMark: ReadMark }[] = [];
  const stay = readMarkStay((id, readMark) => sent.push({ id, readMark }));

  stay.open("manager-1");
  stay.moved("manager-1", 1_000);
  stay.moved("manager-1", 2_000);
  stay.left();
  stay.moved("manager-1", 3_000);
  stay.moved("manager-1", 4_000);
  stay.holdUnread("manager-1")();
  stay.open("manager-1");
  stay.moved("manager-1", 4_000);
  stay.moved("manager-1", 5_000);

  expect(sent).toEqual([
    { id: "manager-1", readMark: READ_MARK.READ },
    { id: "manager-1", readMark: READ_MARK.SEEN },
    { id: "manager-1", readMark: READ_MARK.READ },
    { id: "manager-1", readMark: READ_MARK.SEEN },
  ]);
});

test("an Inbox thread on screen reads each new reply, until Mark unread holds it for the rest of the visit", () => {
  const holds = unreadHolds();

  holds.opened("item-1");
  expect(holds.reads("item-1", true)).toBe(true);
  expect(holds.reads("item-1", false)).toBe(false);

  holds.holdUnread("item-1");
  expect(holds.reads("item-1", true)).toBe(false);

  holds.opened("item-1");
  expect(holds.reads("item-1", true)).toBe(true);

  const letGo = holds.holdUnread("item-1");
  letGo();
  expect(holds.reads("item-1", true)).toBe(true);
});

test("a Manager chat come back to with a row that still reads as read places its New line after the moment it left", () => {
  expect(returnedChatStay("manager-1", { saidAt: 1_000, readThrough: 1_000 }, 2_000)).toEqual({
    agentId: "manager-1",
    newAfter: 2_000,
    newOverOwn: false,
  });
  expect(returnedChatStay("manager-1", { saidAt: 3_000, readThrough: 1_000 }, 2_000)).toEqual({
    agentId: "manager-1",
    newAfter: 1_000,
    newOverOwn: false,
  });
});
