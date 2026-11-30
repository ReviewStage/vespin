// ask-acts-fit-model.test.ts -- an ask's presses stand on one line only where they fit it whole.

import { describe, expect, it } from "vitest";
import { ASK_ACTS_LAYOUT, askActsLayout } from "./ask-acts-fit-model.js";

describe("askActsLayout", () => {
  it.each([
    // Approve, its Recommended tag, and Request changes measured some 426 pt on an iPhone's 330 pt composer (TestFlight 106).
    {
      name: "presses wider than their room stand as rows",
      line: 426,
      room: 330,
      layout: ASK_ACTS_LAYOUT.ROWS,
    },
    {
      name: "presses that fit their room stand on one line",
      line: 300,
      room: 640,
      layout: ASK_ACTS_LAYOUT.LINE,
    },
    {
      name: "presses not yet measured stand as rows",
      line: undefined,
      room: 640,
      layout: ASK_ACTS_LAYOUT.ROWS,
    },
  ])("$name", ({ line, room, layout }) => {
    expect(askActsLayout({ line, room })).toBe(layout);
  });
});
