// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import {
  askPageComment,
  settlePageComment,
  useAnsweredAsk,
  usePageCommentAsk,
} from "./page-section-ask.js";

test("An ask waits until its view is ready, is answered once, and is not answered again by the next mount", () => {
  const answered: string[] = [];

  function View({ ready }: { ready: boolean }) {
    useAnsweredAsk(usePageCommentAsk("page-1"), settlePageComment, ready, (ask) =>
      answered.push(ask.threadId),
    );

    return null;
  }

  const show = (ready: boolean) => {
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(View, { ready })));

    return root;
  };

  askPageComment("page-1", "thread-1");
  const first = show(false);
  expect(answered).toEqual([]);

  act(() => first.render(createElement(View, { ready: true })));
  expect(answered).toEqual(["thread-1"]);

  act(() => first.unmount());
  const second = show(true);
  expect(answered).toEqual(["thread-1"]);

  act(() => askPageComment("page-1", "thread-1"));
  expect(answered).toEqual(["thread-1", "thread-1"]);
  act(() => second.unmount());
});
