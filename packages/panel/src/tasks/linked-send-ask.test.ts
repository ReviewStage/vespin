// @vitest-environment jsdom

import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  QUOTE_PLACE,
} from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { LINKED_SEND_WORDS, type LinkedSendAsk, useLinkedSendAsk } from "./linked-send-ask.js";
import { OpenLinkProvider } from "./use-open-link.js";

const CHAT_ID = "4c0a7b1e-2f7d-4f3c-9d21-6b2f8e0c1a55";
const SOURCE_ID = "2185d442-8e33-44f1-8765-51e918ffa629";
const QUOTED_ID = "00000007";
const MESSAGE_URL = `https://vespin.dev/stage/agent/${SOURCE_ID}/message/${QUOTED_ID}`;
const TEXT = `Can we do something like ${MESSAGE_URL} here?`;

const PREVIEW: MessagePreview = {
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: "user-grace",
  authorName: "Grace Hopper",
  at: Date.UTC(2026, 11, 11, 18, 30),
  sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
  sourceName: "Docs manager",
  text: "Release notes for 4.12 are drafted.",
};

const roots: Root[] = [];

beforeAll(async () => {
  await loadMarkdown();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
  await act(async () => {
    for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
  });
}

async function mountAsk(): Promise<LinkedSendAsk> {
  const held = new Map<"ask", LinkedSendAsk>();

  function Asking() {
    const linked = useLinkedSendAsk({ kind: QUOTE_PLACE.CHAT, agentId: CHAT_ID });
    held.set("ask", linked.linkAsk);

    return createElement(Fragment, null, linked.dialog);
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => {
    root.render(
      withQueryClient(
        createElement(OpenLinkProvider, { value: () => undefined }, createElement(Asking)),
      ),
    );
  });

  const ask = held.get("ask");

  if (ask === undefined) throw new Error("the ask never mounted");

  return ask;
}

function choiceNamed(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((choice) =>
    choice.textContent?.includes(label),
  );

  if (found === undefined) throw new Error(`no choice named ${label}`);

  return found;
}

interface ShownAs {
  readonly withMessage: string;
  readonly linkOnly: string;
}

function shownAs(): ShownAs {
  const words = document.querySelector('[role="alertdialog"]')?.textContent ?? "";
  const [, afterShown = ""] = words.split(LINKED_SEND_WORDS.SHOWN_LABEL);
  const [withMessage = "", linkOnly = ""] = afterShown.split(LINKED_SEND_WORDS.LINK_ONLY_LABEL);

  return { withMessage, linkOnly };
}

interface OpenAsk {
  readonly answer: () => boolean | undefined;
}

async function openAsk(text: string): Promise<OpenAsk> {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () => Promise.resolve({ preview: PREVIEW }),
  });

  const ask = await mountAsk();
  expect(ask.needed(text)).toBe(true);

  const answered = new Map<"shown", boolean | undefined>();

  await act(async () => {
    void ask.ask(text).then((shown) => answered.set("shown", shown));
  });
  await settle();

  return { answer: () => answered.get("shown") };
}

async function press(label: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (button) => button.textContent === label,
  );

  await act(async () => {
    found?.click();
  });
  await settle();
}

test("the send ask draws the message with its quote, and link only as readers without access see it", async () => {
  const asked = await openAsk(TEXT);
  const { withMessage, linkOnly } = shownAs();

  expect(withMessage).toContain("Can we do something like");
  expect(withMessage).toContain(PREVIEW.authorName);
  expect(withMessage).toContain(PREVIEW.text);
  expect(linkOnly).toContain("Can we do something like");
  expect(linkOnly).not.toContain(PREVIEW.authorName);
  expect(linkOnly).not.toContain(PREVIEW.text);

  await act(async () => {
    choiceNamed(LINKED_SEND_WORDS.LINK_ONLY_LABEL).click();
  });

  await press(LINKED_SEND_WORDS.SEND);

  expect(asked.answer()).toBe(false);
});

test("the send ask draws no quote for a link past the three a sent message keeps", async () => {
  const heading = (id: string) =>
    `# [Note](https://vespin.dev/stage/agent/${SOURCE_ID}/message/${id})`;

  const text = [heading("00000001"), heading("00000002"), heading("00000003"), TEXT].join("\n\n");

  await openAsk(text);

  expect(shownAs().withMessage).toContain("Can we do something like");
  expect(shownAs().withMessage).not.toContain(PREVIEW.text);
  expect(shownAs().withMessage).not.toContain(PREVIEW.authorName);
});
