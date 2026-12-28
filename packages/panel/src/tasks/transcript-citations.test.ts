// @vitest-environment jsdom

import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { TranscriptWords } from "./transcript-blocks.js";

const DOCS = "https://react.dev/reference/react/Suspense";

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

async function drawn(text: string, citations = true) {
  handState({});
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => {
    root.render(withQueryClient(createElement(TranscriptWords, { text, citations })));
  });
  await settleQueries();

  return {
    words: container.textContent,
    citations: [
      ...container.querySelectorAll<HTMLAnchorElement>("a[data-slot='hover-card-trigger']"),
    ].map((link) => [link.textContent, link.getAttribute("href")]),
  };
}

test.each([
  ["named by its site", `It streams. [react.dev](${DOCS})`, "It streams. react.dev", "react.dev"],
  [
    "named by its www. site",
    "It streams. [www.React.dev](https://www.react.dev/learn)",
    "It streams. www.React.dev",
    "www.React.dev",
    "https://www.react.dev/learn",
  ],
  ["alone in brackets", `It streams ([Suspense](${DOCS})).`, "It streams Suspense.", "Suspense"],
  [
    "by reference",
    `It streams ([Suspense][1]).\n\n[1]: ${DOCS}`,
    "It streams Suspense.",
    "Suspense",
  ],
])("a web link %s is a citation", async (_, text, words, label, href = DOCS) => {
  expect(await drawn(text)).toEqual({ words, citations: [[label, href]] });
});

test.each([
  ["a link in the sentence", `See [the Suspense page](${DOCS}) first.`],
  ["a bare www. address", "It is up at www.react.dev now."],
  ["a bare address in brackets", `It is up (${DOCS}).`],
  ["a pull request", "It landed ([relay#42](https://github.com/acme/relay/pull/42))."],
])("%s is not a citation", async (_, text) => {
  expect((await drawn(text)).citations).toEqual([]);
});

test("a raw citation tag cannot carry an address the app will not open", async () => {
  expect(
    await drawn('It streams <app-citation to="file:///etc/hosts">here</app-citation>.'),
  ).toEqual({ words: "It streams here.", citations: [] });
});

test("words no agent wrote keep their links as written", async () => {
  expect(await drawn(`It streams ([Suspense](${DOCS})).`, false)).toEqual({
    words: "It streams (Suspense).",
    citations: [],
  });
});
