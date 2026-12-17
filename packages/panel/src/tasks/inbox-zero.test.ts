// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { cardsHeld, INBOX_ZERO_VIEW, InboxZero, type InboxZeroView } from "./inbox-zero.js";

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

function Deck({ count }: { readonly count: number }): React.JSX.Element {
  const hadCards = cardsHeld(count, "workspace-1", "reader-1");

  return createElement(InboxZero, { view: INBOX_ZERO_VIEW.FOCUS, hadCards, toFeed: undefined });
}

test("a view that held a card keeps Inbox zero once its last card drops out, even after the view is left and opened again", () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  act(() => root?.render(createElement(Deck, { count: 1 })));
  act(() => root?.render(createElement(Deck, { count: 0 })));

  expect(host.textContent).toContain("Inbox zero");

  act(() => root?.unmount());
  root = createRoot(host);
  act(() => root?.render(createElement(Deck, { count: 0 })));

  expect(host.textContent).toContain("Inbox zero");
});
