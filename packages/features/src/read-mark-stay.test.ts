/**
 * read-mark-stay.test.ts -- the marks a stay on a task sets, as the iOS app's task page drives it.
 */

import { expect, test } from "vitest";
import { READ_MARK, type ReadMark } from "./read-mark.js";
import { readMarkStay } from "./read-mark-stay.js";

test("a task's agents moving while its page stays open marks it seen, and only that move", () => {
  const sent: { id: string; readMark: ReadMark }[] = [];
  const stay = readMarkStay((id, readMark) => sent.push({ id, readMark }));

  // The page opens on the task with its agents' activity as drawn, then the activity moves once and the page is drawn again unmoved.
  stay.open("task-1");
  stay.moved("task-1", 1_000);
  stay.moved("task-1", 2_000);
  stay.moved("task-1", 2_000);

  expect(sent).toEqual([
    { id: "task-1", readMark: READ_MARK.READ },
    { id: "task-1", readMark: READ_MARK.SEEN },
  ]);
});
