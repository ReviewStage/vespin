// @vitest-environment jsdom

import { holdFrames, settleFrames } from "@repo/ui/testing/frames";
import { mount } from "@repo/ui/testing/mount";
import { relayout } from "@repo/ui/testing/resize-observer";
import type { VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { act, createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { AgentRail, type RailLine } from "./agent-rail.js";

const LINES: readonly RailLine[] = ["first", "second"].map((messageId) => ({
  rowKey: messageId,
  line: { messageId, sender: undefined, words: messageId, sentAt: undefined },
}));

const ROWS: VirtualRowsHandle = {
  bringIn: () => false,
  rowElement: () => undefined,
  blockElement: () => undefined,
  drawnKeys: () => [],
  keys: () => [],
  scrollToEnd: () => undefined,
  scrollBy: () => undefined,
  placeAt: () => undefined,
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("resizes and scrolls wait for one frame to read which lines stand in view", async () => {
  holdFrames();
  const list = document.createElement("div");

  for (const { line } of LINES) {
    list.appendChild(document.createElement("div")).dataset.messageId = line.messageId;
  }

  const container = mount(
    createElement(AgentRail, {
      lines: LINES,
      list: { current: list },
      rows: { current: ROWS },
      bringIn: () => false,
    }),
  );

  const bubble = () => container.querySelector(".ui-transcript-rail > span[aria-hidden]");
  await settleFrames();
  expect(bubble()).toBeNull();

  const measured = vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 9, 9));

  for (const message of list.children) {
    vi.spyOn(message, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 9, 9));
  }

  act(() => {
    relayout([list]);
    list.dispatchEvent(new Event("scroll"));
    list.dispatchEvent(new Event("scroll"));
  });
  expect(measured).not.toHaveBeenCalled();
  expect(bubble()).toBeNull();

  await settleFrames();
  expect(measured).toHaveBeenCalledTimes(1);
  expect(bubble()).not.toBeNull();
});
