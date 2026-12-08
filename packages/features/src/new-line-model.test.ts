import { expect, test } from "vitest";
import { newLineOf, splittingReadThrough } from "./new-line-model.js";

const ROOT = { id: "root", at: 1_000, own: false };
const SECOND = { id: "second", at: 2_000, own: false };
const THIRD = { id: "third", at: 3_000, own: false };
const FOURTH = { id: "fourth", at: 4_000, own: false };
const THREAD = [ROOT, SECOND, THIRD, FOURTH];

function lineOf(readThrough: number | undefined) {
  return newLineOf({
    root: ROOT,
    replies: [SECOND, THIRD, FOURTH],
    unread: true,
    readThrough: splittingReadThrough(THREAD, readThrough),
  });
}

test.each([
  { marked: "from the third message", readThrough: 2_999, line: { id: "third", at: 3_000 } },
  { marked: "with no message", readThrough: 9_000, line: { id: "fourth", at: 4_000 } },
])("a thread marked unread $marked draws New above $line.id", ({ readThrough, line }) => {
  expect(lineOf(readThrough)).toEqual(line);
});
