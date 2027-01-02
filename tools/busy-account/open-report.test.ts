import { expect, it } from "vitest";
import { type OpenMark, openReport } from "./open-report.js";

const KINDS = ["chat", "thread", "transcript", "task"] as const;

function marksOf(contents: readonly number[]): readonly OpenMark[] {
  return KINDS.flatMap((kind) =>
    contents.map((content_ms, at) => ({
      kind,
      source: "local",
      cold: at === 0,
      push_ms: 10,
      content_ms,
      placeholder: "none",
    })),
  );
}

it.each([
  { warm: [10, 20, 200, 300], median: 110, missed: 4 },
  { warm: [99, 100], median: 99.5, missed: 0 },
  { warm: [10, 20, 300], median: 20, missed: 0 },
])("holds the median of the warm opens $warm to the budget, unrounded", (each) => {
  const { kinds, missed } = openReport(marksOf([500, ...each.warm]), each.warm.length + 1);

  expect(kinds.map(({ warm }) => warm.content_ms)).toEqual(KINDS.map(() => each.median));
  expect(missed).toHaveLength(each.missed);
});

it("misses a surface timed fewer times than the rounds, or never", () => {
  const marks = marksOf([50, 50, 50]);
  const short = marks.slice(0, -1).filter(({ kind }) => kind !== "chat");

  expect(openReport(marks, 3).missed).toEqual([]);
  expect(openReport(short, 3).missed).toEqual([
    "chat: no warm open was timed",
    "task: timed 2 of 3 opens",
  ]);
});
