// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import {
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { Button } from "@repo/ui";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Effect } from "effect";
import { act, createElement, Fragment, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { sideBundles } from "../bundle-loader.js";
import { DRAFT_PLACE, type DraftWriter, useDraftWriter } from "../composer-drafts.js";
import type { DescriptionEditorModule } from "../description-editor/contract.js";
import { fakeAppBridge } from "../testing/app-bridge.js";
import { composerEditor, editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { onSideBundles } from "../testing/side-bundles.js";
import { agentsControl } from "../testing/tasks-control.js";
import { InboxAnswerBox } from "./inbox-answer-box.js";
import { InboxFormText } from "./inbox-form-text.js";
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

const ITEM_PLACE = { kind: DRAFT_PLACE.INBOX, taskId: TASK, agentId: AGENT, itemId: ITEM } as const;

const roots: Root[] = [];
const writers: DraftWriter[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const writer of writers.splice(0)) {
    act(() => writer.update(ITEM_PLACE, (was) => ({ ...was, text: "", attachments: [] })));
  }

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
    placeOf: () => ITEM_PLACE,
    onHeld: () => undefined,
    onAcknowledge: () => undefined,
    onMessage: () => undefined,
  };

  // SAFETY: an answer box reads only the fields above from its inbox's control.
  return control as TaskInboxControl;
}

interface Drawn {
  readonly container: HTMLElement;
  readonly writer: DraftWriter;
  readonly quote: (words: string) => void;
}

async function drawnBox(
  around: (box: ReactElement) => ReactElement = (box) => box,
  controls: ReactNode = undefined,
): Promise<Drawn> {
  fakeAppBridge({});
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  let writer: DraftWriter | undefined;
  let quote: ((words: string) => void) | undefined;

  function Writer() {
    writer = useDraftWriter();
    writers.push(writer);

    return null;
  }

  await act(async () =>
    root.render(
      withQueryClient(
        around(
          createElement(
            Fragment,
            null,
            createElement(Writer),
            createElement(InboxAnswerBox, {
              item: ITEM_SENT,
              readerId: undefined,
              control: inboxControl(),
              agent: AGENT_SUMMARY,
              agents: agentsControl({ agents: [AGENT_SUMMARY] }),
              thread: ITEM_SENT.thread ?? [],
              controls,
              skills: undefined,
              keywords: [],
              replyScope: { current: null },
              onQuoteDoor: (door) => {
                quote = door;
              },
              onUnarchiveAgent: () => Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED }),
            }),
          ),
        ),
      ),
    ),
  );
  await settleQueries();

  return {
    container,
    writer: writer ?? assert.fail("the writer stood"),
    quote: (words) => (quote ?? assert.fail("the box offered its quote door"))(words),
  };
}

function standIn(container: HTMLElement): HTMLElement {
  const field = container.querySelector<HTMLElement>(
    'form.inbox-answer [role="textbox"]:not(.ProseMirror)',
  );

  assert.ok(field, "the box draws a field");

  return field;
}

async function pendingEditor(): Promise<{
  readonly around: (box: ReactElement) => ReactElement;
  readonly land: () => Promise<void>;
}> {
  const module = await import("../description-editor/index.js");
  const landing = Promise.withResolvers<DescriptionEditorModule>();
  const bundles = sideBundles({ descriptionEditor: () => landing.promise });
  testQueryClientNow().removeQueries({ queryKey: bundles.descriptionEditor.queryKey });

  return {
    around: (box) => onSideBundles(bundles, box),
    land: async () => {
      await act(async () => landing.resolve(module.descriptionEditor));
      await settleQueries();
    },
  };
}

test("a key typed into an answer box that has just taken focus lands in its editor", async () => {
  const { container } = await drawnBox();

  act(() => standIn(container).focus());

  // SAFETY: the key goes to the element holding focus, and only Tiptap's root carries `editor`.
  const focused = document.activeElement as TiptapEditorHTMLElement | null;
  const editor = focused?.editor;
  assert.ok(editor, "the focused element is the box's editor");

  act(() => {
    editor.view.dispatch(editor.state.tr.insertText("Y"));
  });

  assert.equal(editor.getText(), "Y");
});

test("an opened answer box takes focus back into its editor after its send button sends", async () => {
  const { container } = await drawnBox();

  act(() => standIn(container).focus());
  const editor = composerEditor(container).editor;
  assert.ok(editor, "the box opened its editor");
  act(() => {
    editor.view.dispatch(editor.state.tr.insertText("Ship it"));
  });

  const send = container.querySelector<HTMLButtonElement>(
    'form.inbox-answer button[type="submit"]',
  );

  assert.ok(send, "the box draws its send button");

  act(() => send.focus());
  act(() => send.form?.requestSubmit(send));

  assert.ok(document.activeElement === composerEditor(container), "the editor takes focus back");
});

test("an answer box opened by a restored draft keeps its editor and focus once the draft is cleared", async () => {
  const { container, writer } = await drawnBox();

  act(() => writer.update(ITEM_PLACE, (was) => ({ ...was, text: "Kept" })));
  const editor = composerEditor(container);
  act(() => editor.focus());

  act(() => writer.update(ITEM_PLACE, (was) => ({ ...was, text: "" })));

  assert.ok(document.activeElement === composerEditor(container), "the editor keeps focus");
});

test("an answer box focused while its editor still loads takes focus into the editor once it lands", async () => {
  const editor = await pendingEditor();
  const { container } = await drawnBox(editor.around);

  act(() => standIn(container).focus());
  await editor.land();

  assert.ok(document.activeElement === composerEditor(container), "the editor holds focus");
});

test("keys and a composition typed into an answer box while its editor still loads land in the editor", async () => {
  const editor = await pendingEditor();
  const { container } = await drawnBox(editor.around);
  const field = standIn(container);

  act(() => field.focus());
  act(() => {
    field.dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertText",
        data: "Y",
        bubbles: true,
        cancelable: true,
      }),
    );
    field.append("日本");
    field.dispatchEvent(new CompositionEvent("compositionend", { data: "日本", bubbles: true }));
  });
  await editor.land();

  assert.equal(composerEditor(container).editor?.getText(), "Y日本");
});

test("a composition still open when an answer box's editor lands is taken whole once it ends", async () => {
  const editor = await pendingEditor();
  const { container } = await drawnBox(editor.around);
  const field = standIn(container);

  act(() => field.focus());
  act(() => {
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    field.append("日本");
  });
  await editor.land();
  act(() => {
    field.dispatchEvent(new CompositionEvent("compositionend", { data: "日本", bubbles: true }));
  });

  assert.equal(composerEditor(container).editor?.getText(), "日本");
  assert.ok(document.activeElement === composerEditor(container), "the editor holds focus");
});

test("keys typed into an answer box a drag opens while its editor loads land in the editor with focus", async () => {
  const editor = await pendingEditor();
  const { container } = await drawnBox(editor.around);
  const field = standIn(container);

  act(() => field.focus());
  act(() => {
    field.dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertText",
        data: "Y",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  const over = new Event("dragover", { bubbles: true, cancelable: true });
  Object.defineProperty(over, "dataTransfer", { value: { types: [], files: [] } });
  act(() => {
    field.dispatchEvent(over);
  });
  await editor.land();

  assert.equal(composerEditor(container).editor?.getText(), "Y");
  assert.ok(document.activeElement === composerEditor(container), "the editor holds focus");
});

test("a reply quoted into an answer box while its editor still loads lands in the editor", async () => {
  const editor = await pendingEditor();
  const { container, quote } = await drawnBox(editor.around);

  act(() => quote("At 80%"));
  await editor.land();

  assert.match(composerEditor(container).textContent ?? "", /At 80%/);
});

test("an answer box opened by a draft while its focus waits on the editor takes focus once it lands", async () => {
  const editor = await pendingEditor();
  const { container, writer } = await drawnBox(editor.around);

  act(() => standIn(container).focus());
  act(() => writer.update(ITEM_PLACE, (was) => ({ ...was, text: "Kept" })));
  await editor.land();

  assert.ok(document.activeElement === composerEditor(container), "the editor holds focus");
});

test("an ask option sent from with the note box unopened keeps its focus", async () => {
  const option = createElement(Button, { onClick: () => undefined, children: "Fire at 80%" });
  const { container } = await drawnBox(undefined, option);

  const pressed = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Fire at 80%",
  );

  assert.ok(pressed, "the box draws the ask's option");
  const form = container.querySelector("form");
  assert.ok(form, "the box draws its form");

  act(() => pressed.focus());
  act(() => form.requestSubmit());

  assert.ok(document.activeElement === pressed, "the option keeps focus");
});

test("an ask text field keeps its undo history when the note box opens", async () => {
  const field = createElement(InboxFormText, {
    field: { type: INBOX_FIELD.TEXT, label: "Threshold" },
    control: {
      id: "threshold",
      labelId: "threshold-label",
      "aria-describedby": undefined,
      "aria-invalid": undefined,
      "aria-required": undefined,
    },
    value: "",
    disabled: false,
    onChange: () => undefined,
    doors: {
      self: undefined,
      agent: AGENT_SUMMARY,
      skills: undefined,
      keywords: [],
      onEnter: () => undefined,
    },
  });

  const { container } = await drawnBox(undefined, field);
  const asked = composerEditor(container).editor;
  assert.ok(asked, "the ask draws its field's editor");

  act(() => {
    asked.view.dispatch(asked.state.tr.insertText("80"));
  });
  act(() => standIn(container).focus());
  assert.equal(container.querySelectorAll(".composer-editor").length, 2, "the note box opened");

  assert.ok(
    composerEditor(container).editor?.can().undo() === true,
    "the field can undo its typing",
  );
});
