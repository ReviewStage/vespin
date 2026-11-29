// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";
import { showsInReplay } from "../../session-replay-marks.js";
import { ChannelMessage, ThreadReplies } from "./channel-message.js";

/**
 * channel-message.test.ts -- a thread's summary under its message counts
 * its replies in words and opens the thread when pressed; a reply posted to
 * the channel too names the thread it answers over its words, which opens
 * it, the recording showing the app's words but not the quote.
 */

test("a thread's summary counts its replies and opens the thread", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const holder = document.createElement("div");
  document.body.append(holder);
  const root = createRoot(holder);
  let opened = 0;

  const draw = (count: number) =>
    act(() =>
      root.render(createElement(ThreadReplies, { count, faces: [], onOpen: () => (opened += 1) })),
    );

  await draw(1);
  assert.equal(holder.textContent, "1 reply");
  await draw(3);
  const press = holder.querySelector("button");
  assert.equal(press?.textContent, "3 replies");
  await act(() => press?.click());
  assert.equal(opened, 1);

  await act(() => root.unmount());
  holder.remove();
});

// Note that the regression this catches is the quote of a person's words landing under the unmask mark beside "replied to a thread:", which would send it to session replay.
test("a reply posted to the channel too names its thread over its words, opens it when pressed, and leaves its quote masked", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const holder = document.createElement("div");
  document.body.append(holder);
  const root = createRoot(holder);
  let opened = 0;
  const excerpt = "Cut the release today?";

  await act(() =>
    root.render(
      createElement(ChannelMessage, {
        avatar: null,
        name: "Iris",
        repliedTo: { excerpt, onOpen: () => (opened += 1) },
        children: "Yes, at three.",
      }),
    ),
  );

  const press = holder.querySelector("button");
  assert.equal(press?.textContent, `replied to a thread: ${excerpt}`);
  const words = [...(press?.querySelectorAll("*") ?? [])];
  assert.equal(
    showsInReplay(words.find((each) => each.textContent === "replied to a thread:")),
    true,
  );
  assert.equal(showsInReplay(words.find((each) => each.textContent === excerpt)), false);
  await act(() => press?.click());
  assert.equal(opened, 1);

  await act(() => root.unmount());
  holder.remove();
});

// Note that the regression this catches is the in-thread mark going missing or pressable, or its words masked in the recording, where they are the app's own.
test("a reply posted to the channel too says so under its words in its thread, in words the recording shows, pressing nothing", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const holder = document.createElement("div");
  document.body.append(holder);
  const root = createRoot(holder);

  await act(() =>
    root.render(
      createElement(ChannelMessage, {
        avatar: null,
        name: "Iris",
        alsoSent: true,
        children: "Yes, at three.",
      }),
    ),
  );

  const mark = [...holder.querySelectorAll("*")].findLast(
    (each) => each.textContent === "Also sent to the chat",
  );

  assert.equal(showsInReplay(mark), true);
  assert.equal(holder.querySelector("button"), null);

  await act(() => root.unmount());
  holder.remove();
});
