// @vitest-environment jsdom

import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { TranscriptWords } from "./transcript-blocks.js";

const PULL = "https://github.com/acme/relay/pull/42";

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

const CARD = "[data-mention-card]";

async function cardOf(chip: HTMLElement): Promise<string | null | undefined> {
  document.documentElement.dataset.keyboard = "true";
  act(() => chip.focus());

  const words = await vi.waitFor(
    () => {
      const card = document.querySelector(CARD);

      if (card === null) throw new Error("No card shows yet.");

      return card.textContent;
    },
    { timeout: 2_000 },
  );

  act(() => chip.blur());
  await vi.waitFor(
    () => {
      if (document.querySelector(CARD) !== null) throw new Error("The card still shows.");
    },
    { timeout: 2_000 },
  );

  return words;
}

async function chipsOf(text: string) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(withQueryClient(createElement(TranscriptWords, { text })));
  });
  await settleQueries();
  const chips = [...container.querySelectorAll<HTMLElement>("[data-mention-ref]")];
  const drawn = [];

  for (const chip of chips) drawn.push([chip.textContent, await cardOf(chip)]);

  return drawn;
}

test("a GitHub comment or review link is a comment chip whose card names the pull request it is on", async () => {
  handState({});

  expect(
    await chipsOf(`See ${PULL}#discussion_r1893, ${PULL}#pullrequestreview-7781, and ${PULL}.`),
  ).toEqual([
    ["Comment on relay#42", "Comment on relay#42On pull request relay#42"],
    ["Review on relay#42", "Review on relay#42On pull request relay#42"],
    ["relay#42", `relay#42${PULL}`],
  ]);
});
