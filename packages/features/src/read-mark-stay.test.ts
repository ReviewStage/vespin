import { expect, test } from "vitest";
import { READ_MARK, type ReadMark } from "./read-mark.js";
import { readMarkStay } from "./read-mark-stay.js";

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
  stay.left("manager-1");
  stay.moved("manager-1", 2_000);
  stay.moved("manager-1", 3_000);
  stay.open("manager-1");
  stay.moved("manager-1", 3_000);
  stay.moved("manager-1", 4_000);

  expect(sent).toEqual([
    { id: "manager-1", readMark: READ_MARK.READ },
    { id: "manager-1", readMark: READ_MARK.SEEN },
    { id: "manager-1", readMark: READ_MARK.READ },
    { id: "manager-1", readMark: READ_MARK.SEEN },
  ]);
});
