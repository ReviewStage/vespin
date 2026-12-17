// @vitest-environment jsdom

import { CHAT_EDIT_WORDS } from "@repo/features/manager-chat-view";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { STATUS_TONE } from "../../status-tone.js";
import { ChannelMessage, ThreadReplies } from "./channel-message.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function barText(props: {
  count: number;
  unread?: boolean;
  open?: boolean;
  mark?: { words: string; tone: typeof STATUS_TONE.ATTENTION | typeof STATUS_TONE.NEUTRAL };
}): string {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(ThreadReplies, { faces: [], onOpen: () => {}, ...props })));

  return container.textContent ?? "";
}

test("a thread with unread replies says Unread beside its reply count", () => {
  expect(barText({ count: 1, unread: true })).toBe("1 replyUnread");
});

test("a read thread says only its reply count", () => {
  expect(barText({ count: 2, unread: false })).toBe("2 replies");
});

test("a thread open in the side panel never says Unread", () => {
  expect(barText({ count: 1, unread: true, open: true })).not.toContain("Unread");
});

test("an unread thread with an ask says Unread once, before the ask's reason", () => {
  const text = barText({
    count: 2,
    unread: true,
    mark: { words: "Needs you", tone: STATUS_TONE.ATTENTION },
  });

  expect(text).toBe("2 repliesUnread·Needs you");
});

function messageText(props: {
  edited: boolean;
  editing: boolean;
  continues?: boolean;
  sentAt?: number;
}): string {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(ChannelMessage, {
        avatar: null,
        name: "Ada",
        children: "Which one?",
        ...props,
      }),
    ),
  );

  return container.textContent ?? "";
}

test("an edited message says it was edited after its words", () => {
  expect(messageText({ edited: true, editing: false })).toBe(
    `AdaWhich one?${CHAT_EDIT_WORDS.EDITED}`,
  );
});

test("an edited message being edited again draws only its edit box, with no edited mark", () => {
  expect(messageText({ edited: true, editing: true })).toBe("AdaWhich one?");
});

test("a grouped message being edited draws no sent time in its gutter", () => {
  const sentAt = Date.UTC(2026, 11, 16, 3, 7);
  const grouped = { edited: false, continues: true, sentAt };

  expect(messageText({ ...grouped, editing: false })).not.toBe("Which one?");
  expect(messageText({ ...grouped, editing: true })).toBe("Which one?");
});
