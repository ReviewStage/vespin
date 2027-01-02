// @vitest-environment jsdom

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  QUOTE_PLACE,
} from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { DIALOG_SIZE } from "@repo/ui";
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

type Chat = Pick<AgentSummary, "managerRole">;

const MANAGER_CHAT: Chat = {};

async function mountAsk(chat: Chat): Promise<LinkedSendAsk> {
  const held = new Map<"ask", LinkedSendAsk>();

  function Asking() {
    const linked = useLinkedSendAsk({ kind: QUOTE_PLACE.CHAT, agentId: CHAT_ID }, chat);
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

const UNREADABLE_ID = "00000009";
const UNANSWERED_ID = "00000011";
const AGENT_LINE_ID = "9a3f1c52-7f0e-4a75-9d8b-2f1f6f0c7e11";
const CODER_OPEN_ID = "coder-open";
const CODER_CLOSED_ID = "coder-closed";
const UNREADABLE_URL = `https://vespin.dev/stage/agent/${SOURCE_ID}/message/${UNREADABLE_ID}`;

async function openAsk(text: string, chat: Chat = MANAGER_CHAT): Promise<OpenAsk> {
  handState({});
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: ({ messageId }) =>
      Promise.resolve(
        messageId === UNREADABLE_ID
          ? { failure: AGENT_CALL_FAILURE.NOT_FOUND }
          : messageId === UNANSWERED_ID
            ? { failure: AGENT_CALL_FAILURE.UNANSWERED }
            : {
                ...(messageId === CODER_OPEN_ID ? { copyable: true } : undefined),
                ...(messageId === CODER_CLOSED_ID ? { copyable: false } : undefined),
                preview:
                  messageId === AGENT_LINE_ID ? { ...PREVIEW, authorAgentId: SOURCE_ID } : PREVIEW,
              },
      ),
  });

  const ask = await mountAsk(chat);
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

test("the send ask draws both choices as the sender sees them, at a message's width: the author on each chip, the quote only with the message", async () => {
  const asked = await openAsk(TEXT);
  const { withMessage, linkOnly } = shownAs();

  expect(document.querySelector<HTMLElement>('[role="alertdialog"]')?.dataset.size).toBe(
    DIALOG_SIZE.MESSAGE,
  );
  expect(withMessage).toContain("Can we do something like");
  expect(withMessage).toContain(`Message from ${PREVIEW.authorName}`);
  expect(withMessage).toContain(PREVIEW.text);
  expect(linkOnly).toContain("Can we do something like");
  expect(linkOnly).toContain(`Message from ${PREVIEW.authorName}`);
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
});

test("a message linking only to messages the sender can't open sends as link only without asking", async () => {
  const asked = await openAsk(`Found this: ${UNREADABLE_URL}`);

  expect({
    answer: asked.answer(),
    dialog: document.querySelector('[role="alertdialog"]'),
  }).toEqual({ answer: false, dialog: null });
});

test("a message linking only to an agent's message, which no sent message keeps a copy of, sends as link only without asking", async () => {
  const asked = await openAsk(
    `See https://vespin.dev/stage/agent/${SOURCE_ID}/message/${AGENT_LINE_ID}`,
  );

  expect({
    answer: asked.answer(),
    dialog: document.querySelector('[role="alertdialog"]'),
  }).toEqual({ answer: false, dialog: null });
});

test.each([
  { reach: "every member opens", messageId: CODER_OPEN_ID, asks: true },
  { reach: "some members cannot open", messageId: CODER_CLOSED_ID, asks: false },
])("a link to a coding agent $reach asks: $asks", async ({ messageId, asks }) => {
  await openAsk(`See https://vespin.dev/stage/agent/${SOURCE_ID}/message/${messageId}`);

  expect(document.querySelector('[role="alertdialog"]') !== null).toBe(asks);
});

test("one ask covers the links the sender can open and names the ones going as link only", async () => {
  const asked = await openAsk(`${TEXT} Also ${UNREADABLE_URL}`);
  const words = document.querySelector('[role="alertdialog"]')?.textContent ?? "";

  expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
  expect(words).toContain(LINKED_SEND_WORDS.UNREADABLE_ONE);

  await press(LINKED_SEND_WORDS.SEND);

  expect(asked.answer()).toBe(true);
});

test("a preview read that went unanswered still asks rather than sending link only", async () => {
  await openAsk(`See https://vespin.dev/stage/agent/${SOURCE_ID}/message/${UNANSWERED_ID}`);

  expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
});

test("a message in the sender's own Chief of Staff chat sends with the message without asking", async () => {
  const asked = await openAsk(TEXT, { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF });

  expect({
    answer: asked.answer(),
    dialog: document.querySelector('[role="alertdialog"]'),
  }).toEqual({ answer: true, dialog: null });
});
