// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { CommentThread, CommentThreadMessage } from "./comment-thread.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test("a thread follows its newest message, and leaves a reader's scroll alone otherwise", () => {
  let height = 500;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (words: readonly string[], count: string) =>
    act(() =>
      root.render(
        createElement(
          CommentThread,
          { title: "Comment", count, messages: words.length },
          words.map((each) =>
            createElement(CommentThreadMessage, { key: each, author: { name: "Ada" } }, each),
          ),
        ),
      ),
    );

  draw(["one", "two"], "2 messages");
  const list = container.querySelector("[aria-live]");

  if (list === null) throw new Error("The thread drew no messages");
  expect(list.scrollTop).toBe(500);

  list.scrollTop = 120;
  draw(["one", "two"], "2 messages so far");
  expect(list.scrollTop).toBe(120);

  height = 700;
  draw(["one", "two", "three"], "3 messages");
  expect(list.scrollTop).toBe(700);
});
