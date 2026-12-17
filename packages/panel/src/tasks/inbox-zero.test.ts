// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { INBOX_ZERO_VIEW, InboxZero, type InboxZeroView } from "./inbox-zero.js";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

function drawn(view: InboxZeroView, hadCards: boolean): string {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  act(() => {
    root?.render(createElement(InboxZero, { view, hadCards, toFeed: undefined }));
  });

  const words = host.textContent ?? "";
  act(() => root?.unmount());
  root = undefined;
  host.remove();
  host = undefined;

  return words;
}

test("Focus and Mail tell a member who never had a card that nothing waits on them, and keep Inbox zero for cleared cards", () => {
  for (const view of Object.values(INBOX_ZERO_VIEW)) {
    expect(drawn(view, false)).toContain("Nothing is waiting on you.");
    expect(drawn(view, false)).not.toContain("Inbox zero");
    expect(drawn(view, true)).toContain("Inbox zero");
  }
});
