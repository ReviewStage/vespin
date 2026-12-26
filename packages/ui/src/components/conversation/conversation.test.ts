// @vitest-environment jsdom

import { act, createElement } from "react";
import { expect, test } from "vitest";
import { mountRoot } from "../../testing/mount.js";
import {
  Conversation,
  ConversationContent,
  ConversationRows,
  ConversationScrollButton,
} from "./conversation.js";

test("marks ConversationContent virtualized only while ConversationRows is mounted", () => {
  const { container, root } = mountRoot(
    createElement(
      Conversation,
      null,
      createElement(ConversationContent, null, createElement("div", null, "Plain thread")),
    ),
  );

  const log = container.querySelector(".conversation-log");
  expect(log?.getAttribute("data-virtualized")).toBeNull();

  act(() =>
    root.render(
      createElement(
        Conversation,
        null,
        createElement(
          ConversationContent,
          null,
          createElement(ConversationRows, {
            keys: ["a"],
            estimate: 40,
            gap: 0,
            children: (index) => createElement("div", null, `row-${index}`),
          }),
        ),
      ),
    ),
  );

  expect(container.querySelector(".conversation-log")?.getAttribute("data-virtualized")).toBe(
    "true",
  );

  act(() =>
    root.render(
      createElement(
        Conversation,
        null,
        createElement(ConversationContent, null, createElement("div", null, "Plain thread")),
      ),
    ),
  );

  expect(container.querySelector(".conversation-log")?.getAttribute("data-virtualized")).toBeNull();
});

test("shows the way back to the newest line from the first wheel up until it is pressed", () => {
  const { container } = mountRoot(
    createElement(
      Conversation,
      null,
      createElement(ConversationContent, null, createElement("div", null, "Plain thread")),
      createElement(ConversationScrollButton),
    ),
  );

  const log = container.querySelector('[role="log"]');

  if (log === null) throw new Error("The conversation drew no log");
  Object.defineProperties(log, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });

  const wayBack = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Scroll to the newest line"]');

  expect(wayBack()).toBeNull();

  act(() => log.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true })));
  expect(wayBack()).not.toBeNull();

  act(() => wayBack()?.click());
  expect(wayBack()).toBeNull();
  expect(log.scrollTop).toBe(400);
});
