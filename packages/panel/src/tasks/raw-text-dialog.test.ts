// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type ChatCreatingCallAnswerView } from "@repo/features/agent-view";
import { RAW_TEXT_WORDS } from "@repo/features/raw-text";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { useRawText } from "./raw-text-dialog.js";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

function Opened({ editedAt }: { editedAt: number | null }): ReactNode {
  const raw = useRawText({
    text: "Ship it?",
    ask: { ask: { type: "decide", options: [{ label: "Ship" }], status: "open" } },
    versions:
      editedAt === null ? undefined : { agentId: "agent-1", message: { id: "a3c9e1f4", editedAt } },
    createdBy: { agentId: "agent-1", messageId: "a3c9e1f4" },
  });

  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: raw.item?.onSelect }),
    raw.dialog,
  );
}

function blockTitles(): readonly (string | null)[] {
  return [...document.querySelectorAll('[role=dialog] [data-slot="code-block-title"]')].map(
    (title) => title.textContent,
  );
}

async function openedOver(
  answer: Promise<ChatCreatingCallAnswerView>,
  editedAt: number | null = null,
): Promise<void> {
  const settings = stateWith({}, {}).settings ?? assert.fail("the idle document has settings");
  handState({}, { settings: { ...settings, stored: { ...settings.stored, developerMode: true } } });
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_CHAT_SENT]: () => answer,
    [ACT_KIND.AGENTS_CHAT_VERSIONS]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  });
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root?.render(withQueryClient(createElement(Opened, { editedAt }))));
  await settle();
  await act(async () => container.querySelector("button")?.click());
  await settle();
}

test("an agent's message waits on its tool call without showing its text first, then shows the call alone", async () => {
  const answer = Promise.withResolvers<ChatCreatingCallAnswerView>();
  await openedOver(answer.promise);
  assert.ok(document.querySelector("[role=dialog]") !== null);
  expect(blockTitles()).toEqual([]);

  answer.resolve({ call: { tool: "chat_send", input: { text: "Ship it?" } } });
  await settle();
  expect(blockTitles()).toEqual(["Tool call · chat_send"]);
});

test("an agent's message with no tool call found shows its text and ask, and says so", async () => {
  await openedOver(Promise.resolve({ uncalled: true }));
  expect(blockTitles()).toEqual([RAW_TEXT_WORDS.TEXT, RAW_TEXT_WORDS.ASK]);
  assert.ok(document.body.textContent?.includes(RAW_TEXT_WORDS.UNCALLED));
});

test("an edited message whose earlier versions can't be read still shows its current text beside the call, and says so", async () => {
  await openedOver(
    Promise.resolve({ call: { tool: "chat_send", input: { text: "Ship?" } } }),
    3_000,
  );
  expect(blockTitles()).toEqual([RAW_TEXT_WORDS.TEXT, "Tool call · chat_send"]);
  assert.ok(document.body.textContent?.includes(RAW_TEXT_WORDS.VERSIONS_UNREAD));
});
