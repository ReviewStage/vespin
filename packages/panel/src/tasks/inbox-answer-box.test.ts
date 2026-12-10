// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { DRAFT_PLACE } from "../composer-drafts.js";
import { fakeAppBridge } from "../testing/app-bridge.js";
import { editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl } from "../testing/tasks-control.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import type { TaskInboxControl } from "./use-task-inbox.js";

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const ITEM = "a1b2c3d4-0000-4000-8000-000000000001";

const AGENT_SUMMARY: AgentSummary = {
  id: AGENT,
  taskId: TASK,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Alerts",
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const ITEM_SENT: InboxItem = {
  id: ITEM,
  agentId: AGENT,
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Alert at 80%?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  thread: [
    {
      id: "f1b2c3d4-0000-4000-8000-000000000001",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Should the alert fire at 80% of the budget?",
      createdAt: 1_000,
    },
  ],
  postedAt: 1_000,
  updatedAt: 1_000,
};

const roots: Root[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function inboxControl(): TaskInboxControl {
  const control: Partial<TaskInboxControl> = {
    failed: false,
    sending: new Set(),
    notes: new Map(),
    onDropNote: () => undefined,
    draftOf: () => EMPTY_INBOX_DRAFT,
    placeOf: (item) => ({
      kind: DRAFT_PLACE.INBOX,
      taskId: TASK,
      agentId: item.agentId,
      itemId: item.id,
    }),
    onHeld: () => undefined,
    onAcknowledge: () => undefined,
    onMessage: () => undefined,
  };

  // SAFETY: an answer box reads only the fields above from its inbox's control.
  return control as TaskInboxControl;
}

async function drawnBox(): Promise<HTMLElement> {
  fakeAppBridge({});
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(InboxAnswerBox, {
          item: ITEM_SENT,
          readerId: undefined,
          control: inboxControl(),
          agent: AGENT_SUMMARY,
          agents: agentsControl({ agents: [AGENT_SUMMARY] }),
          thread: ITEM_SENT.thread ?? [],
          controls: undefined,
          skills: undefined,
          keywords: [],
          replyScope: { current: null },
          onUnarchiveAgent: () => Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED }),
        }),
      ),
    ),
  );
  await settleQueries();

  return container;
}

test("a key typed into an answer box that has just taken focus lands in its editor", async () => {
  const container = await drawnBox();
  const field = container.querySelector<HTMLElement>('form.inbox-answer [role="textbox"]');
  assert.ok(field);

  act(() => field.focus());

  // SAFETY: the key goes to the element holding focus, and only Tiptap's root carries `editor`.
  const focused = document.activeElement as TiptapEditorHTMLElement | null;
  const editor = focused?.editor;
  assert.ok(editor, "the focused element is the box's editor");

  act(() => {
    editor.view.dispatch(editor.state.tr.insertText("Y"));
  });

  assert.equal(editor.getText(), "Y");
});
