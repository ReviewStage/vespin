import { expect, test } from "vitest";
import {
  cardNewFrom,
  cardNewLineOf,
  type NewLineThread,
  newLineHolds,
  newLineOf,
  splittingReadThrough,
  threadWroteThrough,
} from "./new-line-model.js";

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

test.each([
  { read: "read through the second", readThrough: 2_500, from: 2 },
  { read: "never read", readThrough: null, from: 0 },
  { read: "read through the end", readThrough: 9_000, from: undefined },
])("a feed card $read starts at $from", ({ readThrough, from }) => {
  const replies = [SECOND, THIRD, FOURTH];
  const line = cardNewLineOf({ root: ROOT, replies, unread: readThrough !== 9_000, readThrough });

  expect(cardNewFrom(ROOT, replies, line)).toBe(from);
});

test.each([
  { wrote: "replied", after: { replies: [SECOND, { id: "reply", at: 3_000, own: true }] } },
  { wrote: "answered its ask", after: { answeredAt: 3_000 } },
])("a New line held above a message the reader since $wrote gives way", ({ after }) => {
  const holds = newLineHolds();
  const asked: NewLineThread = { root: ROOT, replies: [SECOND], unread: true, readThrough: 1_500 };
  const wrote: NewLineThread = { ...asked, ...after };

  const lineOf = (thread: NewLineThread) =>
    holds.line("card", true, cardNewLineOf(thread), threadWroteThrough(thread));

  expect(lineOf(asked)).toEqual({ id: "second", at: 2_000 });
  expect(lineOf(wrote)).toBeNull();
});
