// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import { MessageQuoteCard } from "./message-quote-card.js";

const WORDS = "Open Vercel and go to the code-website project, then Settings, then Production.";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test("pressing the quoted words opens the message, and Show more unfolds them instead", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(240);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
  const opened = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      createElement(MessageQuoteCard, {
        face: null,
        name: "Website Manager",
        at: Date.UTC(2026, 11, 11, 13, 36),
        source: "Switch production domains",
        words: WORDS,
        onOpen: opened,
        children: createElement("p", null, WORDS),
      }),
    ),
  );
  act(() => relayout());

  const more = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Show more",
  );

  act(() => more?.click());

  const unfolded = opened.mock.calls.length;
  act(() => container.querySelector("p")?.click());

  expect({
    unfolded,
    fold: more?.textContent,
    opened: opened.mock.calls.length,
  }).toEqual({ unfolded: 0, fold: "Show less", opened: 1 });
});

test("pressing the author's name opens the author, and the rest of the card still opens the message", () => {
  const opened = vi.fn();
  const authored = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      createElement(MessageQuoteCard, {
        face: null,
        name: "Ada Lovelace",
        at: Date.UTC(2026, 11, 11, 13, 36),
        source: "Chat with Launch Notes",
        words: WORDS,
        onOpen: opened,
        onAuthor: authored,
        children: createElement("p", null, WORDS),
      }),
    ),
  );

  act(() => container.querySelector<HTMLElement>("[aria-label='Open Ada Lovelace']")?.click());
  const afterAuthor = { authored: authored.mock.calls.length, opened: opened.mock.calls.length };
  act(() => container.querySelector("p")?.click());

  expect({
    afterAuthor,
    opened: opened.mock.calls.length,
  }).toEqual({ afterAuthor: { authored: 1, opened: 0 }, opened: 1 });
});
