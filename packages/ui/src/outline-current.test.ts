import { expect, test } from "vitest";
import { NO_OUTLINE_HEADING, outlineCurrentAt } from "./outline-current.js";

const TOPS = [100, 400, 900, 950] as const;

test.each([
  {
    name: "before the first heading",
    line: 50,
    bottom: 600,
    atEnd: false,
    current: NO_OUTLINE_HEADING,
  },
  {
    name: "the last heading past the reading line",
    line: 500,
    bottom: 800,
    atEnd: false,
    current: 1,
  },
  {
    name: "the last heading in view once scrolled to the end",
    line: 700,
    bottom: 1000,
    atEnd: true,
    current: 3,
  },
])("marks $name", ({ line, bottom, atEnd, current }) => {
  expect(outlineCurrentAt(TOPS, { line, bottom, atEnd })).toBe(current);
});
