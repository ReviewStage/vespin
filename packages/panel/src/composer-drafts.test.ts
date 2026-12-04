// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { DRAFT_WORD } from "@repo/ui";
import { agentTab } from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import { Clock, Context, Effect, Schema } from "effect";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { heldLines, keptLines, useDraftsOwner } from "./composer-drafts.js";
import { DesktopTasks } from "./desktop/desktop-tasks.js";

import type { MessageSender } from "./tasks/use-agent-composer.js";
import { NO_LOOKS } from "./tasks/use-task-looks.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  typeInComposer,
} from "./testing/composer.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { resetOutbox } from "./testing/outbox.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { sidebarTaskRow } from "./testing/sidebar-task.js";
import { agentsControl, taskAgentsOf, tasksControl } from "./testing/tasks-control.js";
import { windowRouter } from "./testing/window-router.js";

beforeEach(resetOutbox);

function task(id: string, name: string, agentId: string) {
  const summary: Task = {
    id,
    workspaceId: "workspace-personal",
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    description: { body: `# ${name}`, assumptions: [] },
  };

  const agent: AgentSummary = {
    id: agentId,
    taskId: id,
    model: "openai/gpt-5.6-sol",
    effort: "high",
    title: `${name} agent`,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };

  return { plan: summary, agent };
}

const INVITES = task(
  "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  "Teammate invitations",
  "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
);

const BILLING = task(
  "0c9a3f1e-6b2d-4e8f-a1c7-3d5e7f9a1b2c",
  "Billing export",
  "9d2b7b5f-4e3f-4e9c-9c77-7a5d8b3f4c32",
);

const roots: Root[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

interface Identity {
  readonly id?: string;
  readonly email: string;
}

function SignedIn({ account }: { account: Identity | undefined }): null {
  useDraftsOwner(account);

  return null;
}

function leaveWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("blur"));
  });
}

function closeWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });

  for (const root of roots.splice(0)) act(() => root.unmount());
}

const DEAN = { id: "user-dean", email: "dean@example.com" } as const;
const SAM = { id: "user-sam", email: "sam@example.com" } as const;

const NEVER_ANSWERED: MessageSender = () => new Promise(() => undefined);

function openWindow() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const show = async (
    open: typeof INVITES,
    {
      onTask = false,
      send = NEVER_ANSWERED,
      account,
    }: { onTask?: boolean; send?: MessageSender; account?: Identity } = {},
  ) => {
    const openTab = agentTab(open.agent.id);

    const tasks = tasksControl({
      page: TASKS_PAGE.TASK,
      tasks: [INVITES.plan, BILLING.plan],
      activeTaskId: open.plan.id,
      region: { kind: TASK_REGION.READY, task: open.plan },
      mainTabs: {
        ...tasksControl().mainTabs,
        tabs: [openTab],
        tab: onTask ? undefined : openTab,
        openAgents: [open.agent.id],
      },
      agents: taskAgentsOf(
        agentsControl({
          agents: [open.agent],
          agentIds: [open.agent.id],
          onMessage: (agentId, message) => send(agentId, message),
        }),
      ),
    });

    const rows = [INVITES.plan, BILLING.plan].map((summary) =>
      sidebarTaskRow(tasks, summary, {
        key: summary.id,
        current: summary.id === open.plan.id,
        now: 3,
        onOpen: () => undefined,
      }),
    );

    await act(async () =>
      root.render(
        windowRouter().provide(
          withQueryClient(
            createElement(
              Fragment,
              null,
              createElement(SignedIn, { account }),
              createElement("ul", null, rows),
              createElement(DesktopTasks, {
                looks: NO_LOOKS,
                tasks: tasks,
              }),
            ),
          ),
        ),
      ),
    );
    await settle();
  };

  const row = (name: string) =>
    [...container.querySelectorAll<HTMLElement>("ul > li")].find((each) =>
      each.textContent?.includes(name),
    ) ?? assert.fail(`the sidebar lists ${name}`);

  return {
    container,
    show,
    box: () => composerEditor(container).textContent,
    rowDrafted: (name: string) =>
      row(name).querySelector(`[role="img"][aria-label="${DRAFT_WORD}"]`) !== null,
    tabDrafted: (label: string) => {
      const tab =
        [...container.querySelectorAll<HTMLElement>(".ui-tab")].find(
          (each) => each.querySelector(".ui-tab-label")?.textContent === label,
        ) ?? assert.fail(`the column draws ${label}'s tab`);

      return tab.querySelector(`.ui-tab-end-mark [aria-label="${DRAFT_WORD}"]`) !== null;
    },
  };
}

function keptWords(): readonly string[] {
  const kept: { text: string }[] = JSON.parse(
    window.localStorage.getItem("app.composerDrafts") ?? "[]",
  );

  return kept.map((entry) => entry.text);
}

it.effect("words not yet written reach storage at once as the window is closed", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));
    const app = openWindow();
    yield* Effect.promise(() => app.show(INVITES, { account: DEAN }));
    typeInComposer(app.container, "Expire invites");
    yield* Effect.promise(settle);
    assert.deepEqual(keptWords(), [], "the typing has not rested");

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    assert.deepEqual(keptWords(), ["Expire invites"]);
  }),
);

test("a draft outlasts a reload of the window, words and mark alike", async () => {
  const before = openWindow();
  await before.show(INVITES);
  typeInComposer(before.container, "Expire invites after a week");
  await settle();
  closeWindow();

  const after = openWindow();
  await after.show(BILLING);
  assert.equal(after.rowDrafted(INVITES.plan.name), true);
  await after.show(INVITES);
  assert.equal(after.box(), "Expire invites after a week");
});

function signedIn(account: { readonly id: string; readonly email: string }): void {
  closeWindow();

  const Owner = () => {
    useDraftsOwner(account);

    return null;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(windowRouter().provide(withQueryClient(createElement(Owner)))));
}

test("lines a window holds for an account are drawn for no other signing in to it, and wait for their writer", () => {
  const lines = heldLines<{ readonly id: string }>();
  const ada = { id: "account-ada", email: "ada@acme.test" };

  const Owner = ({ account }: { readonly account: typeof ada }) => {
    useDraftsOwner(account);

    return null;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const signIn = (account: typeof ada) =>
    act(() =>
      root.render(windowRouter().provide(withQueryClient(createElement(Owner, { account })))),
    );

  signIn(ada);
  lines.set(() => [{ id: "refused-1" }]);
  signIn({ id: "account-grace", email: "grace@acme.test" });
  assert.deepEqual(lines.store.state, []);

  signIn(ada);
  assert.deepEqual(lines.store.state, [{ id: "refused-1" }]);
});

test("a window that read kept lines before another let them go never writes them back as it adds its own", () => {
  const key = "app.testKeptLinesStale";

  const lines = keptLines<{ readonly id: string }, { readonly id: string }>({
    key,
    kept: Schema.Struct({ id: Schema.String }),
    toKept: (line) => line,
    fromKept: (kept) => kept,
    idOf: (kept) => kept.id,
  });

  const ada = { id: "account-ada", email: "ada@acme.test" };
  signedIn(ada);
  lines.set(() => [{ id: "sent" }]);
  assert.deepEqual(lines.store.state, [{ id: "sent" }]);

  window.localStorage.setItem(key, "[]");
  lines.set((now) => [...now, { id: "new" }]);

  signedIn(ada);
  assert.deepEqual(lines.store.state, [{ id: "new" }]);
});

test("a draft is its account's: another signing in on the same Mac meets none of it, and its writer finds it again", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  typeInComposer(app.container, "Expire invites after a week");
  await settle();

  await app.show(INVITES, { account: SAM });
  assert.equal(app.box(), "");
  await app.show(BILLING, { account: SAM });
  assert.equal(app.rowDrafted(INVITES.plan.name), false);
  closeWindow();

  const relaunched = openWindow();
  await relaunched.show(INVITES, { account: SAM });
  assert.equal(relaunched.box(), "", "nor after a relaunch");
  await relaunched.show(INVITES, { account: DEAN });
  assert.equal(relaunched.box(), "Expire invites after a week");
  await relaunched.show(BILLING, { account: DEAN });
  assert.equal(relaunched.rowDrafted(INVITES.plan.name), true);
});

function keptEntry(accountId: string, taskId: string, agentId: string, text: string) {
  return { accountId, place: { kind: "agent", taskId: taskId, agentId }, text };
}

test("words another window wrote for another box stand in storage when this window writes before it hears of them", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  typeInComposer(app.container, "Fix login");
  await settle();
  leaveWindow();

  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      ...JSON.parse(window.localStorage.getItem("app.composerDrafts") ?? "[]"),
      keptEntry(DEAN.id, "plan-elsewhere", "agent-elsewhere", "Ship the export"),
    ]),
  );
  typeInComposer(app.container, " now");
  await settle();
  leaveWindow();

  assert.deepEqual(keptWords(), ["Ship the export", "Fix login now"]);
});
