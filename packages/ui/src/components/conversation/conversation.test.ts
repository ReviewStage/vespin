// @vitest-environment jsdom

import { act, createElement } from "react";
import { expect, test } from "vitest";
import { mountRoot } from "../../testing/mount.js";
import { Conversation, ConversationContent, ConversationRows } from "./conversation.js";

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
