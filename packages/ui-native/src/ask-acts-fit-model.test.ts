import { expect, test } from "vitest";
import { ASK_ACTS_LAYOUT, askActsLayout, roomMoved } from "./ask-acts-fit-model.js";

test("acts stand in the line only while it fits its room", () => {
  expect(askActsLayout({ line: 300, room: 300 })).toBe(ASK_ACTS_LAYOUT.LINE);
  expect(askActsLayout({ line: 300.4, room: 300 })).toBe(ASK_ACTS_LAYOUT.LINE);
  expect(askActsLayout({ line: 450, room: 300 })).toBe(ASK_ACTS_LAYOUT.ROWS);
});

test("a line is measured again once its room moves, never over a rounding difference", () => {
  expect(roomMoved(300, 700)).toBe(true);
  expect(roomMoved(700, 300)).toBe(true);
  expect(roomMoved(300, 300.4)).toBe(false);
});
