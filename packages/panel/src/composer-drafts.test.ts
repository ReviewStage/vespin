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

// Each test's host starts with no message on its way.
beforeEach(resetOutbox);

/**
 * A draft as the developer meets it: words typed in one task's agent's box
 * wait there while another task is open and while the agent's tab is away,
 * which its task's sidebar row marks with the Draft pencil while another
 * task is open, and only then, and its own tab while another of the open
 * task's tabs is chosen, outlast a reload of the window, and go with the message that sends them;
 * and an inbox card's answer, kept the same way, until the agent changes
 * the item it answers.
 */

/** A task with one agent of its own, open on its agent's tab. */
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

// Landed before any box renders, as the panel lands it after its first paint.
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

/** A signed-in identity: its id, where it was stored with one, and its address. */
interface Identity {
  readonly id?: string;
  readonly email: string;
}

/** The account signed in to the window, as the panel's root hands it the drafts. */
function SignedIn({ account }: { account: Identity | undefined }): null {
  useDraftsOwner(account);

  return null;
}

/** The developer moving to another window, which takes the focus from this one, as a window's own blur says. */
function leaveWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("blur"));
  });
}

/** Closes the window standing, its document ending (`pagehide`), as a reload or a relaunch does. */
function closeWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });

  for (const root of roots.splice(0)) act(() => root.unmount());
}

const DEAN = { id: "user-dean", email: "dean@example.com" } as const;
const SAM = { id: "user-sam", email: "sam@example.com" } as const;

/** Sends nothing anywhere: every message stays out, unanswered. */
const NEVER_ANSWERED: MessageSender = () => new Promise(() => undefined);

/**
 * A window, as one launch of it holds: the sidebar's row
 * of each task beside the plan's column, open on `open`'s agent's tab, or on
 * its plan's own where `onPlan`, its messages sent through `send`.
 */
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

  /** The sidebar's row of a task. */
  const row = (name: string) =>
    [...container.querySelectorAll<HTMLElement>("ul > li")].find((each) =>
      each.textContent?.includes(name),
    ) ?? assert.fail(`the sidebar lists ${name}`);

  return {
    container,
    show,
    /** The words the open agent's box shows. */
    box: () => composerEditor(container).textContent,
    /** Whether a task's sidebar row wears the Draft pencil. */
    rowDrafted: (name: string) =>
      row(name).querySelector(`[role="img"][aria-label="${DRAFT_WORD}"]`) !== null,
    /** Whether an agent's tab in the plan's column wears the Draft pencil. */
    tabDrafted: (label: string) => {
      const tab =
        [...container.querySelectorAll<HTMLElement>(".ui-tab")].find(
          (each) => each.querySelector(".ui-tab-label")?.textContent === label,
        ) ?? assert.fail(`the column draws ${label}'s tab`);

      return tab.querySelector(`.ui-tab-end-mark [aria-label="${DRAFT_WORD}"]`) !== null;
    },
  };
}

/** The words storage keeps, draft by draft. */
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

/** Closes the window standing and opens it afresh, signed in as `account`. */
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

  // Another window lets the line go, a write this one has not heard.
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

/** A draft as storage keeps it: an agent's words on a plan, by the account that wrote them. */
function keptEntry(accountId: string, taskId: string, agentId: string, text: string) {
  return { accountId, place: { kind: "agent", taskId: taskId, agentId }, text };
}

test("words another window wrote for another box stand in storage when this window writes before it hears of them", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  typeInComposer(app.container, "Fix login");
  await settle();
  leaveWindow();

  // The other window's write, which this one has not heard of as its own write lands.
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
