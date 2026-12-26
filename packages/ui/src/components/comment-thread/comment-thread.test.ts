// @vitest-environment jsdom

import { act, createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { mountRoot } from "../../testing/mount.js";
import { CommentThread, CommentThreadMessage } from "./comment-thread.js";

afterEach(() => {
  vi.restoreAllMocks();
});

test("a thread follows its newest message, and leaves a reader's scroll alone otherwise", () => {
  let height = 500;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
  const { container, root } = mountRoot(null);

  const draw = (words: readonly string[], count: string) =>
    act(() =>
      root.render(
        createElement(
          CommentThread,
          { title: "Comment", count, messages: words.length, context: "The quoted words" },
          words.map((each) =>
            createElement(CommentThreadMessage, { key: each, author: { name: "Ada" } }, each),
          ),
        ),
      ),
    );

  draw(["one", "two"], "2 messages");
  const list = container.querySelector(".ui-ct__scroll");

  if (list === null) throw new Error("The thread drew no messages");
  expect(list.scrollTop).toBe(500);
  expect(container.textContent).toContain("The quoted words");
  expect(list.textContent).not.toContain("The quoted words");

  list.scrollTop = 120;
  draw(["one", "two"], "2 messages so far");
  expect(list.scrollTop).toBe(120);

  draw(["two"], "1 message");
  expect(list.scrollTop).toBe(120);

  height = 700;
  draw(["two", "three"], "2 messages");
  expect(list.scrollTop).toBe(700);
});
