// @vitest-environment jsdom

import { act, createElement, memo } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import {
  askPageComment,
  askPictureComment,
  settlePageComment,
  useAnsweredAsk,
  useOpenOnPictureAsk,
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

test("A picture read after its memoized view first drew opens from the view's newest pictures", () => {
  const opened: number[] = [];

  const View = memo(function View({ ids }: { ids: readonly string[] }) {
    useOpenOnPictureAsk(ids, (id) => opened.push(ids.indexOf(id)));

    return null;
  });

  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(View, { ids: [] })));
  act(() => root.render(createElement(View, { ids: ["picture-1"] })));
  act(() => askPictureComment("picture-1", "thread-1"));

  expect(opened).toEqual([0]);
  act(() => root.unmount());
});
