// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { act } from "react";
import { afterEach, beforeEach, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = "user-reader";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const AGENT: ListedAgent = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: TASK_ID,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Digest",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const TASKS: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [ACME],
  tasks: [
    {
      id: TASK_ID,
      workspaceId: ACME.id,
      name: "Weekly digest",
      createdAt: 1,
      updatedAt: 2,
      repository: null,
      agents: { total: 1, working: 0, pullRequestTotal: 0 },
    },
  ],
  taskAgents: [AGENT],
};

function note(id: string, title: string, said: readonly number[]): InboxItem {
  return {
    id,
    agentId: AGENT.id,
    key: id.slice(-4),
    revision: said.length,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    unread: true,
    thread: said.map((at) => ({
      id: `${id.slice(0, -4)}${at.toString().padStart(4, "0")}`,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: `${title} at ${String(at)}.`,
      createdAt: at,
    })),
    postedAt: said[0] ?? 0,
    updatedAt: said.at(-1) ?? 0,
  };
}

const SUBJECT = note("a1b2c3d4-0000-4000-8000-000000000001", "Subject line drafted", [3_000]);

const BUTTON = note("a1b2c3d4-0000-4000-8000-000000000002", "Button wording picked", [4_000]);

function settled(item: InboxItem): InboxItem {
  return { ...item, status: INBOX_STATUS.CLOSED, unread: false };
}

const ROLLOUT = settled(note("a1b2c3d4-0000-4000-8000-000000000003", "Rollout planned", [1_000]));

const RENAME = settled(note("a1b2c3d4-0000-4000-8000-000000000004", "Rename finished", [2_000]));

function itemsRead(items: readonly InboxItem[]) {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: items } } };
}

function cardTitled(title: string): HTMLElement {
  const card = [...document.querySelectorAll<HTMLElement>("[data-place-key]")].find((each) =>
    each.textContent?.includes(title),
  );

  assert.ok(card, `the feed draws ${title}`);

  return card;
}

function drawnTitles(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-place-key]")].flatMap((card) =>
    [SUBJECT.title, BUTTON.title, ROLLOUT.title, RENAME.title].filter((title) =>
      card.textContent?.includes(title),
    ),
  );
}

function findWords(words: string): void {
  const field = document.querySelector<HTMLInputElement>('[role="search"] input');
  assert.ok(field, "the find bar is open");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(field, words);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function foldOf(card: HTMLElement): HTMLElement {
  const fold = card.querySelector<HTMLElement>("[data-feed-card-fold] button");

  assert.ok(fold, "the card can be folded");

  return fold;
}

beforeEach(() => {
  window.localStorage.setItem("app.inboxShow", JSON.stringify("all"));
  window.localStorage.setItem("app.inboxWhose", JSON.stringify({ kind: "everyone" }));
  installScrollIntoView();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a window return lays new activity afresh in place, keeping a card the reader folded folded", async () => {
  const { account } = signedInAs({ id: READER, email: "dana@example.com", name: "Dana Reyes" });

  handState(
    {},
    {
      account,
      tasks: TASKS,
      inbox: {
        waiting: [],
        tasks: [{ taskId: TASK_ID, items: 2, updatedAt: 4_000 }],
        failedRuns: [],
      },
      [LIVE_READ.INBOX_ITEMS]: itemsRead([SUBJECT, BUTTON]),
      [LIVE_READ.MANAGER_THREADS]: { [READER]: { rows: { threads: [] } } },
    },
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);

  assert.deepEqual(drawnTitles(), [BUTTON.title, SUBJECT.title]);

  act(() => foldOf(cardTitled(BUTTON.title)).click());

  assert.equal(foldOf(cardTitled(BUTTON.title)).getAttribute("aria-expanded"), "false");

  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("blur")));
  await settleWindow();

  await layAppState(() => ({
    [LIVE_READ.INBOX_ITEMS]: itemsRead([note(SUBJECT.id, SUBJECT.title, [3_000, 5_000]), BUTTON]),
  }));

  await settleWindow();

  assert.deepEqual(drawnTitles(), [BUTTON.title, SUBJECT.title]);

  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("focus")));
  await settleWindow();

  assert.deepEqual(drawnTitles(), [SUBJECT.title, BUTTON.title]);
  assert.equal(foldOf(cardTitled(BUTTON.title)).getAttribute("aria-expanded"), "false");
});

test("find draws only the card holding a match in the folded Handled section", async () => {
  vi.stubGlobal("Highlight", class extends Set<AbstractRange> {});
  vi.stubGlobal("CSS", { highlights: new Map() });
  const { account } = signedInAs({ id: READER, email: "dana@example.com", name: "Dana Reyes" });

  handState(
    {},
    {
      account,
      tasks: TASKS,
      inbox: {
        waiting: [],
        tasks: [{ taskId: TASK_ID, items: 2, updatedAt: 2_000 }],
        failedRuns: [],
      },
      [LIVE_READ.INBOX_ITEMS]: itemsRead([ROLLOUT, RENAME]),
      [LIVE_READ.MANAGER_THREADS]: { [READER]: { rows: { threads: [] } } },
    },
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);

  assert.deepEqual(drawnTitles(), []);

  act(() => {
    runAppCommand(APP_COMMAND.FIND);
  });
  await settleWindow();
  findWords("rename");
  await settleWindow();

  assert.deepEqual(drawnTitles(), [RENAME.title]);
});
