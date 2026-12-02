// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type AgentAgentAnswer } from "@repo/features/agent-view";
import {
  AGENT_BRIEF,
  AGENT_STATUS,
  type AgentStatus,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { fakeAppBridge } from "../testing/app-bridge.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { menuItem } from "../testing/desktop-inbox.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { ToastHost } from "../toast.js";
import { AgentTab } from "./agent-tab.js";

/**
 * agent-tab-send.test.ts -- a message sent from an agent's tab stands in
 * its transcript at once as the developer's line, the box empty and taking
 * words, and the row the service writes for it lands in the line's place,
 * drawn once, whichever of the row and the send's answer comes first; a
 * message refused stays where it went, marked Not delivered, whether its tab
 * stood as it landed or not, or the window reloaded since, its alert offering Retry and Edit; the working line stands from the
 * press, before the service takes the line. Synthetic throughout.
 */

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const KEY = "d16fbf9e-8c7d-42d0-9abb-be91cf7d8076";

/** When the tests press Send, by a clock they hold still. */
const PRESSED_AT = Date.parse("2026-10-30T15:42:00Z");

const AGENT_SUMMARY: AgentSummary = {
  id: AGENT,
  taskId: TASK,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Fix the tile",
  createdAt: 1_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  brief: AGENT_BRIEF.DESCRIPTION,
};

const MESSAGES: readonly AgentTranscriptMessage[] = [
  { id: "plan", role: MESSAGE_ROLE.USER, parts: [{ type: "text", text: "# Fix the tile" }] },
  {
    id: "turn-1",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, { type: "text", text: "Looking at the tile." }],
    startedAt: 2_000,
    finishedAt: 80_000,
  },
];

const TAKEN: AgentAgentAnswer = {
  agent: {
    id: AGENT,
    taskId: TASK,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: null,
    createdAt: 1_000,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
  },
};

const roots: Root[] = [];
let laid: HTMLStyleElement | undefined;

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  laid?.remove();
  laid = undefined;

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

/**
 * The agent's tab, its sends answered only as the test lets it and its
 * transcript pushed with `later` once the test releases it.
 */
async function drawnTab(
  later: readonly AgentTranscriptMessage[],
  agent = AGENT_SUMMARY,
  /** What each page says of the agent: the first, and the one that lands `later`. */
  statuses: readonly [AgentStatus, AgentStatus] = [AGENT_STATUS.COMPLETED, AGENT_STATUS.COMPLETED],
) {
  fakeAppBridge({});
  const answers: ((answer: AgentAgentAnswer) => void)[] = [];
  const sent: { text: string; clientKey: string }[] = [];
  let release: () => void = () => undefined;

  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  const page = (messages: readonly AgentTranscriptMessage[], status: AgentStatus) => ({
    messages: [...messages],
    cursor: "2:0",
    status,
    title: null,
  });

  pushedTranscripts(
    () => [page(MESSAGES, statuses[0]), page([...MESSAGES, ...later], statuses[1])],
    {
      page: 1,
      release: released,
    },
  );

  const control = agentsControl({
    agents: [agent],
    onMessage: (_agentId, { text, clientKey }) => {
      sent.push({ text, clientKey });

      return new Promise((resolve) => answers.push(resolve));
    },
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  let drawn = agent;

  const draw = (open: boolean) =>
    act(async () =>
      root.render(
        withQueryClient(
          createElement(
            "div",
            null,
            open
              ? createElement(AgentTab, {
                  agent: drawn,
                  control,
                  shown: true,
                  onOpenSubagent: () => undefined,
                  onOpenTarget: () => undefined,
                  onHeld: () => undefined,
                })
              : null,
            createElement(ToastHost),
          ),
        ),
      ),
    );

  await draw(true);
  await settle();

  return {
    container,
    sent,
    send: async (words: string) => {
      typeInComposer(container, words);
      pressInComposer(container, "Enter");
      await settle();
    },
    answer: async (index: number, answer: AgentAgentAnswer) => {
      act(() => answers[index]?.(answer));
      await settle();
    },
    landRow: async () => {
      release();
      await settle();
    },
    /** Closes the tab, the window standing, as another tab or task opening does. */
    close: async () => {
      await draw(false);
      await settle();
    },
    /** Opens the tab again in the same window. */
    open: async () => {
      await draw(true);
      await settle();
    },
    /** Draws the agent as its task's list next carries it. */
    row: async (next: AgentSummary) => {
      drawn = next;
      await draw(true);
      await settle();
    },
    /** Draws the agent archived, as its task's list carries it once archived. */
    archive: async () => {
      drawn = { ...agent, archivedAt: 5 };
      await draw(true);
      await settle();
    },
    /** Picks `label` from the menu of the red alert beside the line reading `words`. */
    pick: async (words: string, label: string) => {
      const [line] = [...container.querySelectorAll<HTMLElement>(".is-user")].filter((each) =>
        each.textContent?.includes(words),
      );

      const mark =
        line?.querySelector<HTMLButtonElement>('button[aria-label="Not delivered"]') ??
        assert.fail("the line wears the red alert");

      await act(async () => mark.click());
      await act(async () => menuItem(label).click());
      await settle();
    },
    /** The developer's lines in the transcript reading `words`. */
    lines: (words: string) =>
      [...container.querySelectorAll<HTMLElement>(".is-user")].filter((each) =>
        each.textContent?.includes(words),
      ),
  };
}

/** The row of the transcript's list a line is drawn in. */
function rowOf(line: HTMLElement | undefined): Element {
  return line?.closest("[data-row-key]") ?? assert.fail("the line is drawn in a row of the list");
}

test("a message sent stands in the transcript at once with its time, the box empty and taking words, and its row lands in its place, drawn once, before the send answers", async () => {
  vi.spyOn(crypto, "randomUUID").mockReturnValue(KEY);
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);

  const row: AgentTranscriptMessage = {
    id: "row-1",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Now the dark variant." }],
    clientId: sentLineId(KEY),
    sentAt: 90_000,
  };

  const tab = await drawnTab([row]);
  await tab.send("Now the dark variant.");

  const editor = composerEditor(tab.container);
  assert.equal(editor.textContent, "");
  assert.equal(editor.getAttribute("aria-disabled"), null, "the box takes words");
  assert.equal(document.activeElement, editor, "and keeps the caret");
  const [pending] = tab.lines("Now the dark variant.");
  const drawnAt = rowOf(pending);
  assert.equal(
    drawnAt.querySelector("time")?.getAttribute("datetime"),
    new Date(PRESSED_AT).toISOString(),
    "the press's time stands under it before its row lands",
  );

  await tab.landRow();
  const landed = tab.lines("Now the dark variant.");
  assert.equal(landed.length, 1, "the row takes the line's place rather than standing beside it");
  assert.ok(rowOf(landed[0]) === drawnAt, "in the same row of the list");

  await tab.answer(0, TAKEN);
  assert.equal(tab.lines("Now the dark variant.").length, 1);
});

/** What the time under a line is led by where it did not go, said as an alert. */
function statusOf(line: HTMLElement | undefined): string | null | undefined {
  return line?.querySelector('.ui-message-line [role="alert"]')?.textContent;
}

test("a message refused stays where it went, marked Not delivered, the box empty, and its alert's Retry sends it again under its key as the newest line", async () => {
  const tab = await drawnTab([]);
  await tab.send("Rebase on main");
  await tab.send("Then fix CI");

  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  assert.equal(
    composerEditor(tab.container).textContent,
    "",
    "the words never come back into the box",
  );
  assert.equal(statusOf(tab.lines("Rebase on main")[0]), "Not delivered");
  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Then fix CI"],
    "the line behind it still goes",
  );
  await tab.answer(1, TAKEN);

  await tab.pick("Rebase on main", "Retry");
  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Then fix CI", "Rebase on main"],
  );
  assert.equal(tab.sent[2]?.clientKey, tab.sent[0]?.clientKey);
  const order = [...tab.container.querySelectorAll(".is-user")].map((each) => each.textContent);
  assert.ok(
    order.findIndex((words) => words?.includes("Rebase on main")) >
      order.findIndex((words) => words?.includes("Then fix CI")),
    "the line tried again stands last",
  );
  assert.equal(statusOf(tab.lines("Rebase on main")[0]), undefined, "and is on its way again");
});

test("Edit takes a message that did not go back into the box, ahead of the words written since, and lets its line go", async () => {
  const tab = await drawnTab([]);
  await tab.send("Rebase on main");
  typeInComposer(tab.container, "Then fix CI");

  await tab.answer(0, { failure: AGENT_CALL_FAILURE.UNANSWERED });
  await tab.pick("Rebase on main", "Edit");
  assert.equal(tab.lines("Rebase on main").length, 0, "the line is gone");
  pressInComposer(tab.container, "Enter");
  await settle();

  assert.deepEqual(
    tab.sent.map((each) => each.text),
    ["Rebase on main", "Rebase on main\n\nThen fix CI"],
  );
  assert.notEqual(tab.sent[1]?.clientKey, tab.sent[0]?.clientKey, "as a message of its own");
});
