// @vitest-environment jsdom

import type { WebSource } from "@repo/features/web-sources";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { fakeAppBridge } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { LinkPreviewCard } from "./link-preview-card.js";
import { TranscriptSources, TranscriptWords, TurnSourcesProvider } from "./transcript-blocks.js";

const GUIDE: WebSource = { title: "The guide", url: "https://docs.effect.test/guide" };

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

beforeEach(() => {
  fakeAppBridge({ wantTaskListRows: () => () => undefined });
  handState({});
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(node)));
  await settleQueries();

  return container;
}

function reply(text: string): ReactNode {
  return createElement(
    TurnSourcesProvider,
    { value: [GUIDE] },
    createElement(TranscriptWords, { text }),
  );
}

test("a link to a source names its site, which find and copy leave out, and another link does not", async () => {
  const container = await mount(
    reply(`Per [the guide](${GUIDE.url}#layers), not [a blog](https://blog.test/a).`),
  );

  const [cited, other] = container.querySelectorAll("a");

  expect(cited?.getAttribute("href")).toBe(`${GUIDE.url}#layers`);
  expect(cited?.textContent).toBe("the guidedocs.effect.test");
  expect(cited?.querySelector(`[${FIND_SKIP_ATTRIBUTE}]`)?.textContent).toBe("docs.effect.test");
  expect(other?.textContent).toBe("a blog");
});

test.each([GUIDE.url, `[docs.effect.test](${GUIDE.url})`])(
  "a source written as %s draws its site alone, which find reads as the reply's words",
  async (written) => {
    const container = await mount(reply(`See ${written} for more.`));

    expect(container.querySelector("a")?.textContent).toBe("docs.effect.test");
    expect(container.querySelector(`a [${FIND_SKIP_ATTRIBUTE}]`)).toBeNull();
  },
);

test("a source's name in its hover card is kept out of session replays", async () => {
  await mount(createElement(LinkPreviewCard, { href: GUIDE.url, title: GUIDE.title }));

  const name = [...document.querySelectorAll("span")].find(
    (span) => span.childElementCount === 0 && span.textContent === GUIDE.title,
  );

  expect(name?.closest(`.${REPLAY_PRIVATE.split(" ").join(".")}`)).not.toBeNull();
  expect(name).toBeDefined();
});

test("the sources a reply cites fold under a count, each a link by its title", async () => {
  const container = await mount(createElement(TranscriptSources, { sources: [GUIDE] }));
  const summary = container.querySelector("summary");

  expect(summary?.textContent).toBe("Used 1 source");
  expect(container.querySelector("a")).toBeNull();
  await act(async () => summary?.click());
  expect(container.querySelector("a")?.getAttribute("href")).toBe(GUIDE.url);
  expect(container.querySelector("a")?.textContent).toBe(GUIDE.title);
});

test("a reply that cites nothing draws no sources", async () => {
  const container = await mount(createElement(TranscriptSources, { sources: [] }));

  expect(container.textContent).toBe("");
});
