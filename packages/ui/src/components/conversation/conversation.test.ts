// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Conversation, ConversationContent, ConversationRows } from "./conversation.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

class NoopResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= NoopResizeObserver;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(node));

  return { container, root };
}

test("marks ConversationContent virtualized only while ConversationRows is mounted", () => {
  const { container, root } = mount(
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
