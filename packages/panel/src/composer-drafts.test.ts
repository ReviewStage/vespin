// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessageParams,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import type { AppHostRead, AppInboxItems } from "@repo/host/app-state";
import { DRAFT_WORD } from "@repo/ui";
import { agentTab, draftTab, sameTab, TAB_WORDS } from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import { Clock, Context, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import {
  DRAFT_PLACE,
  type DraftControl,
  type DraftWriter,
  heldLines,
  keptLines,
  useDraft,
  useDraftsOwner,
  useDraftWriter,
} from "./composer-drafts.js";
import { DesktopTasks } from "./desktop/desktop-tasks.js";

import {
  type HeldComposer,
  type MessageSender,
  useAgentComposer,
} from "./tasks/use-agent-composer.js";
import type { MainTab } from "./tasks/use-main-tabs.js";
import { type TaskInboxControl, useTaskInbox } from "./tasks/use-task-inbox.js";
import { NO_LOOKS } from "./tasks/use-task-looks.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import { handHostReads, handInboxItems, writeListedTasks } from "./testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "./testing/composer.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { drawnSidebar, sidebarProps } from "./testing/desktop-sidebar.js";
import { outboxed, resetOutbox, unsendOutbox, useOutbox } from "./testing/outbox.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { sidebarTaskRow } from "./testing/sidebar-task.js";
import { agentsControl, listedAgent, taskAgentsOf, tasksControl } from "./testing/tasks-control.js";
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

test("words typed in one task's agent's box wait there while another task is open, its row wearing the Draft pencil only meanwhile", async () => {
  const app = openWindow();
  await app.show(INVITES);
  typeInComposer(app.container, "Expire invites after a week");
  await settle();
  assert.equal(app.rowDrafted(INVITES.plan.name), false, "the open task's box shows its words");

  await app.show(BILLING);
  assert.equal(app.box(), "", "another task's agent starts from nothing of this one's");
  assert.equal(app.rowDrafted(INVITES.plan.name), true, "the draft is marked while away");
  assert.equal(app.rowDrafted(BILLING.plan.name), false, "only the task holding it is marked");

  await app.show(INVITES, { onTask: true });
  assert.equal(app.rowDrafted(INVITES.plan.name), false, "nor while another of its tabs is chosen");

  await app.show(INVITES);
  assert.equal(app.box(), "Expire invites after a week");
  assert.equal(app.rowDrafted(INVITES.plan.name), false);
});

test("an agent's tab wears the Draft pencil while another of its task's tabs is chosen, its open task's row none", async () => {
  const app = openWindow();
  await app.show(INVITES);
  typeInComposer(app.container, "Expire invites after a week");
  await settle();
  assert.equal(app.tabDrafted(INVITES.agent.title ?? ""), false, "its box shows its words");

  await app.show(INVITES, { onTask: true });
  assert.equal(app.tabDrafted(INVITES.agent.title ?? ""), true, "its words are a tab away");
  assert.equal(app.rowDrafted(INVITES.plan.name), false, "its task is still the one open");

  await app.show(INVITES);
  assert.equal(app.tabDrafted(INVITES.agent.title ?? ""), false);
});

/** Longer than the typing rests before the drafts are written to storage. */
const PAST_STORE_PAUSE = "300 millis";

/** The words storage keeps, draft by draft. */
function keptWords(): readonly string[] {
  const kept: { text: string }[] = JSON.parse(
    window.localStorage.getItem("app.composerDrafts") ?? "[]",
  );

  return kept.map((entry) => entry.text);
}

/** Every write of the drafts to storage from here on, by the words it kept. */
function draftWrites(): () => readonly (readonly string[])[] {
  const writes: (readonly string[])[] = [];
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    write.call(this, key, value);

    if (key === "app.composerDrafts") writes.push(keptWords());
  });

  return () => writes;
}

it.effect(
  "a burst of keys is held at once and written to storage once, after the typing rests",
  () =>
    Effect.gen(function* () {
      const writes = draftWrites();
      serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));
      const app = openWindow();
      yield* Effect.promise(() => app.show(INVITES, { account: DEAN }));

      for (const keys of ["Expire", " invites", " after", " a week"]) {
        typeInComposer(app.container, keys);
        yield* Effect.promise(settle);
        yield* TestClock.adjust("100 millis");
      }

      assert.equal(app.box(), "Expire invites after a week", "the box holds every key at once");
      assert.deepEqual(writes(), [], "nothing is written while the keys come");

      yield* TestClock.adjust(PAST_STORE_PAUSE);
      yield* Effect.promise(settle);
      assert.deepEqual(writes(), [["Expire invites after a week"]], "the burst is written once");
    }),
);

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

test("lines a window keeps for its account outlast a reload, but for what storage leaves out, and reach no other account", () => {
  const lines = keptLines<
    { readonly id: string; readonly words: string; readonly files: readonly string[] },
    { readonly id: string; readonly words: string }
  >({
    key: "app.testKeptLines",
    kept: Schema.Struct({ id: Schema.String, words: Schema.String }),
    toKept: ({ files: _files, ...kept }) => kept,
    fromKept: (kept) => ({ ...kept, files: [] }),
    idOf: (kept) => kept.id,
  });

  const ada = { id: "account-ada", email: "ada@acme.test" };

  signedIn(ada);
  lines.set(() => [{ id: "held-1", words: "Say who it goes to.", files: ["invite.png"] }]);

  signedIn(ada);
  assert.deepEqual(lines.store.state, [{ id: "held-1", words: "Say who it goes to.", files: [] }]);
  signedIn({ id: "account-grace", email: "grace@acme.test" });
  assert.deepEqual(lines.store.state, []);
});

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

test("lines a window holds for an account stay once the window draws itself again as the same account", () => {
  const lines = heldLines<{ readonly id: string }>();
  const ada = { id: "account-ada", email: "ada@acme.test" };

  const Owner = () => {
    useDraftsOwner(ada);

    return null;
  };

  const drawWindow = () => {
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    roots.push(root);
    act(() => root.render(windowRouter().provide(withQueryClient(createElement(Owner)))));

    return root;
  };

  const first = drawWindow();
  lines.set(() => [{ id: "refused-1" }]);
  // The window's root draws itself again in the same document, as a boundary recovering from a throw does.
  act(() => first.unmount());
  drawWindow();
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

test("a message sent takes its words out of the draft, so the box comes back empty and nothing is marked", async () => {
  const sent: string[] = [];

  const send: MessageSender = (_agentId, { text }) => {
    sent.push(text);

    return new Promise(() => undefined);
  };

  const app = openWindow();
  await app.show(INVITES, { send });
  typeInComposer(app.container, "Expire invites after a week");
  await settle();
  pressInComposer(app.container, "Enter");
  await settle();
  assert.deepEqual(sent, ["Expire invites after a week"]);

  await app.show(BILLING);
  assert.equal(app.rowDrafted(INVITES.plan.name), false, "the mark goes with the words");
  await app.show(INVITES, { onTask: true });
  assert.equal(app.tabDrafted(INVITES.agent.title ?? ""), false);
  await app.show(INVITES);
  assert.equal(app.box(), "");
});

test("a box emptied by hand lets its draft go, and its mark with it", async () => {
  const app = openWindow();
  await app.show(INVITES);
  typeInComposer(app.container, "Expire invites after a week");
  await settle();

  const editor = composerEditor(app.container).editor ?? assert.fail("the box's editor is running");
  act(() => editor.commands.clearContent(true));
  await settle();
  await app.show(BILLING);
  assert.equal(app.rowDrafted(INVITES.plan.name), false);
  await app.show(INVITES, { onTask: true });
  assert.equal(app.tabDrafted(INVITES.agent.title ?? ""), false);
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

test("accounts whose identity holds no id are told apart by their address, so neither reads the other's draft", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: { email: DEAN.email } });
  typeInComposer(app.container, "Expire invites after a week");
  await settle();

  await app.show(INVITES, { account: { email: SAM.email } });
  assert.equal(app.box(), "");
  await app.show(BILLING, { account: { email: SAM.email } });
  assert.equal(app.rowDrafted(INVITES.plan.name), false);
  await app.show(INVITES, { account: { email: DEAN.email } });
  assert.equal(app.box(), "Expire invites after a week");
});

test("the drafts an account kept under its address are its own still once its identity learns its id", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: { email: DEAN.email } });
  typeInComposer(app.container, "Expire invites after a week");
  await settle();

  await app.show(INVITES, { account: DEAN });
  assert.equal(app.box(), "Expire invites after a week");
  await app.show(BILLING, { account: DEAN });
  assert.equal(app.rowDrafted(INVITES.plan.name), true);
});

/** A draft as storage keeps it: an agent's words on a plan, by the account that wrote them. */
function keptEntry(accountId: string, taskId: string, agentId: string, text: string) {
  return { accountId, place: { kind: "agent", taskId: taskId, agentId }, text };
}

test("past the most drafts kept, the oldest written goes, whosever it is, and the window lets go of it as storage does", async () => {
  // Dean's draft on Teammate invitations is the oldest; Sam's on Billing export the newest.
  const filler = Array.from({ length: 198 }, (_, at) =>
    keptEntry(DEAN.id, `plan-${at}`, `agent-${at}`, `Draft ${at}`),
  );

  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Expire invites after a week"),
      ...filler,
      keptEntry(SAM.id, BILLING.plan.id, BILLING.agent.id, "Also the CSV"),
    ]),
  );
  const app = openWindow();
  await app.show(BILLING, { account: DEAN });
  assert.equal(app.rowDrafted(INVITES.plan.name), true);

  typeInComposer(app.container, "Monthly, not weekly");
  await settle();
  leaveWindow();
  await settle();
  assert.equal(app.rowDrafted(INVITES.plan.name), false, "the oldest is let go as it is written");

  for (const root of roots.splice(0)) act(() => root.unmount());

  const sam = openWindow();
  await sam.show(BILLING, { account: SAM });
  assert.equal(sam.box(), "Also the CSV", "a newer draft of another account's stands");
});

test("where an account kept a draft for one place under its id and a later one under its address, the later stands once both are its id's", async () => {
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Expire after a month"),
      keptEntry(DEAN.email, INVITES.plan.id, INVITES.agent.id, "Expire invites after a week"),
    ]),
  );
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  assert.equal(app.box(), "Expire invites after a week");
});

test("a New task draft kept with its words alone restores, and one kept with its repository restores with it", async () => {
  const before = { kind: DRAFT_PLACE.NEW_TASK, workspaceId: "workspace-personal" } as const;
  const after = { kind: DRAFT_PLACE.NEW_TASK, workspaceId: "workspace-team" } as const;

  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      { accountId: DEAN.id, place: before, text: "Export billing as CSV" },
      { accountId: DEAN.id, place: after, text: "Fix the invite email", repository: "acme/web" },
    ]),
  );
  const held: DraftControl[] = [];

  function Boxes(): null {
    useDraftsOwner(DEAN);
    held[0] = useDraft(before);
    held[1] = useDraft(after);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Boxes)))));

  const [old, kept] = held;
  assert.equal(old?.draft.text, "Export billing as CSV");
  assert.equal(old?.draft.repository, undefined);
  assert.equal(kept?.draft.text, "Fix the invite email");
  assert.equal(kept?.draft.repository, "acme/web");
});

test("the files attached to a draft while only the account's address was known stay with it once its identity learns its id", async () => {
  const place = { kind: DRAFT_PLACE.EDIT, agentId: "agent-1", messageId: "message-1" } as const;
  const picture = { name: "login.png", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;
  let held: DraftControl | undefined;

  function Box({ account }: { account: Identity }): null {
    useDraftsOwner(account);
    held = useDraft(place);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const show = (account: Identity) =>
    act(async () =>
      root.render(windowRouter().provide(withQueryClient(createElement(Box, { account })))),
    );

  await show({ email: DEAN.email });
  const box = () => held ?? assert.fail("the box is drawn");
  act(() => box().update((was) => ({ ...was, text: "Like this", attachments: [picture] })));

  await show(DEAN);
  assert.equal(box().draft.text, "Like this");
  assert.deepEqual(
    box().draft.attachments.map((each) => each.name),
    ["login.png"],
    "the picture is kept in this window alone, and moves with the words",
  );
});

test("an inbox answer's picture moves with it as the id lands before its words reach storage, its unset steps and press read as storage leaves them out", async () => {
  const place = {
    kind: DRAFT_PLACE.INBOX,
    taskId: INVITES.plan.id,
    agentId: INVITES.agent.id,
    itemId: "item-1",
  } as const;

  const picture = { name: "diagram.png", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;
  let held: DraftControl | undefined;

  function Box({ account }: { account: Identity }): null {
    useDraftsOwner(account);
    held = useDraft(place);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const show = (account: Identity) =>
    act(async () =>
      root.render(windowRouter().provide(withQueryClient(createElement(Box, { account })))),
    );

  await show({ email: DEAN.email });
  const box = () => held ?? assert.fail("the box is drawn");
  act(() =>
    box().update((was) => ({
      ...was,
      text: "Looks good",
      attachments: [picture],
      steps: undefined,
      press: undefined,
    })),
  );

  await show(DEAN);
  assert.equal(box().draft.text, "Looks good");
  assert.deepEqual(
    box().draft.attachments.map((each) => each.name),
    ["diagram.png"],
  );
});

test("where the id's own later words win a place its address held a picture at, the picture stays with the words it was attached to rather than joining them", async () => {
  const place = { kind: DRAFT_PLACE.EDIT, agentId: "agent-1", messageId: "message-1" } as const;
  const picture = { name: "old.png", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;
  let held: DraftControl | undefined;

  function Box({ account }: { account: Identity }): null {
    useDraftsOwner(account);
    held = useDraft(place);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const show = (account: Identity) =>
    act(async () =>
      root.render(windowRouter().provide(withQueryClient(createElement(Box, { account })))),
    );

  await show({ email: DEAN.email });
  const box = () => held ?? assert.fail("the box is drawn");
  act(() =>
    box().update((was) => ({ ...was, text: "See old screenshot", attachments: [picture] })),
  );
  leaveWindow();
  // Another window, already knowing the id, writes the same place later.
  const kept = JSON.parse(window.localStorage.getItem("app.composerDrafts") ?? "[]");
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([...kept, { accountId: DEAN.id, place, text: "Send the new contract" }]),
  );

  await show(DEAN);
  assert.equal(box().draft.text, "Send the new contract");
  assert.deepEqual(box().draft.attachments, []);
});

/** The window's motion as a Mac with none reduced answers it. */
function answerMotion(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

/** No one signed in to the window drawing `element`, which reads its drafts as the window's root does. */
function NoOneSignedIn(): null {
  useDraftsOwner(undefined);

  return null;
}

/** `element` as a window no one is signed in to draws it, its drafts read afresh from storage. */
function signedOut(element: React.ReactElement): React.ReactElement {
  return createElement(Fragment, null, createElement(NoOneSignedIn), element);
}

/**
 * The sidebar itself, open on `open`'s agent's tab from the tab pinned to it
 * where `pinned`, which the sidebar then marks in place of the task's row.
 */
async function sidebarOn(open: typeof INVITES, pinned: boolean) {
  answerMotion();
  fakeAppBridge({});

  const pin = {
    task: open.plan.id,
    tab: agentTab(open.agent.id),
    label: "Agent",
    at: 5,
    model: open.agent.model,
  };

  writeListedTasks({
    taskAgentPins: pinned ? [{ agentId: open.agent.id, taskId: open.plan.id, pinnedAt: 5 }] : [],
  });

  const tasks = tasksControl({
    page: TASKS_PAGE.TASK,
    tasks: [INVITES.plan, BILLING.plan],
    activeTaskId: open.plan.id,
    chosenPin: pinned ? pin : undefined,
    listedAgents: [listedAgent(open.agent)],
    mainTabs: {
      ...tasksControl().mainTabs,
      tabs: [pin.tab],
      tab: pin.tab,
      openAgents: [open.agent.id],
    },
    agents: taskAgentsOf(agentsControl({ agents: [open.agent], agentIds: [open.agent.id] })),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      windowRouter().provide(withQueryClient(signedOut(drawnSidebar(sidebarProps(tasks))))),
    ),
  );
  await settle();

  return (name: string) =>
    (
      [...container.querySelectorAll<HTMLElement>("ul > li > button")].find(
        (row) => row.querySelector(".ui-list-row-title")?.firstChild?.textContent === name,
      ) ?? assert.fail(`the sidebar lists ${name}`)
    ).querySelector(`[role="img"][aria-label="${DRAFT_WORD}"]`) !== null;
}

test("a task opened from a tab pinned to the sidebar is open still, so its row wears no Draft pencil", async () => {
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      { ...keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Expire"), accountId: null },
    ]),
  );
  const fromPin = await sidebarOn(INVITES, true);
  assert.equal(fromPin(INVITES.plan.name), false);

  for (const root of roots.splice(0)) act(() => root.unmount());

  const away = await sidebarOn(BILLING, false);
  assert.equal(away(INVITES.plan.name), true);
});

/** The key the Teammate invitations task's draft agent starts under. */
const DRAFT_KEY = "draft-invites";

/** The account's feed holding each plan's items as given, which the window's inboxes draw first. */
function feedOf(plans: Record<string, readonly InboxItem[]>): AppHostRead<AppInboxItems> {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: plans } };
}

/**
 * The window open on the Teammate invitations task with `tabs` beside its
 * plan's, `chosen` among them, its agent standing as `agent` says, the draft
 * agent's under `DRAFT_KEY` holding `opening`, its inbox holding one open
 * item (`approval`), and its sidebar row beside the column; the drafts are
 * what storage holds.
 */
async function columnOn(
  tabs: readonly MainTab[],
  chosen: MainTab | undefined,
  agent = INVITES.agent,
  opening = "",
) {
  handInboxItems(feedOf({ [INVITES.plan.id]: [approval(1)] }));

  const tasks = tasksControl({
    page: TASKS_PAGE.TASK,
    tasks: [INVITES.plan],
    activeTaskId: INVITES.plan.id,
    region: { kind: TASK_REGION.READY, task: INVITES.plan },
    mainTabs: {
      ...tasksControl().mainTabs,
      tabs,
      tab: chosen,
      openAgents: tabs.some((tab) => sameTab(tab, agentTab(INVITES.agent.id)))
        ? [INVITES.agent.id]
        : [],
    },
    agents: taskAgentsOf({
      ...agentsControl({ agents: [agent], agentIds: [agent.id] }),
      draft: {
        id: DRAFT_KEY,
        prompt: opening,
        attachments: [],
        choice: undefined,
        disabledServers: [],
      },
    }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      windowRouter().provide(
        withQueryClient(
          createElement(
            Fragment,
            null,
            createElement(
              "ul",
              null,
              sidebarTaskRow(tasks, INVITES.plan, {
                current: true,
                now: 3,
                onOpen: () => undefined,
              }),
            ),
            createElement(DesktopTasks, { looks: NO_LOOKS, tasks: tasks }),
          ),
        ),
      ),
    ),
  );
  await settle();
  const pencil = `[role="img"][aria-label="${DRAFT_WORD}"]`;

  return {
    // Note that the task's row is the one in the list drawn first, since the column's Inbox draws rows of its own that may wear a pencil.
    rowDrafted: () => container.querySelector(`:scope > ul > li > button ${pencil}`) !== null,
    tabDrafted: (label: string) =>
      (
        [...container.querySelectorAll<HTMLElement>(".ui-tab")].find(
          // Note that the label's own words are read apart from what follows them, the Inbox's count.
          (each) => each.querySelector(".ui-tab-label")?.firstChild?.textContent === label,
        ) ?? assert.fail(`the column draws ${label}'s tab`)
      ).querySelector(`.ui-tab-end-mark ${pencil}`) !== null,
    unmount: () => {
      for (const each of roots.splice(0)) act(() => each.unmount());
    },
  };
}

test("a draft agent's first message marks its tab while another is chosen, never its open task's row", async () => {
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      {
        accountId: null,
        place: { kind: "newAgent", taskId: INVITES.plan.id, draftId: DRAFT_KEY },
        text: "Write the expiry job",
      },
    ]),
  );
  const tabs = [draftTab(DRAFT_KEY)];

  for (const [chosen, draftMarked] of [
    [undefined, true],
    [draftTab(DRAFT_KEY), false],
  ] as const) {
    const column = await columnOn(tabs, chosen, INVITES.agent, "Write the expiry job");
    assert.equal(column.tabDrafted(TAB_WORDS.NEW_AGENT), draftMarked);
    assert.equal(column.rowDrafted(), false);
    column.unmount();
  }
});

test("a draft agent's tab holding no words wears no Draft pencil", async () => {
  const column = await columnOn([draftTab(DRAFT_KEY)], undefined);
  assert.equal(column.tabDrafted(TAB_WORDS.NEW_AGENT), false);
});

test("a draft behind no open tab of its task's, or behind a failed agent's, leaves the task's row unmarked while it is open", async () => {
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      { ...keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Expire"), accountId: null },
    ]),
  );
  const closed = await columnOn([], undefined);
  assert.equal(closed.rowDrafted(), false, "the agent's tab is closed, but its task is open");
  closed.unmount();

  const failed = { ...INVITES.agent, status: AGENT_STATUS.FAILED };
  const marked = await columnOn([agentTab(INVITES.agent.id)], undefined, failed);
  assert.equal(marked.tabDrafted(INVITES.agent.title ?? ""), false);
  assert.equal(marked.rowDrafted(), false);
});

/** An item of the Teammate invitations agent's, open and asking for an approval, at `revision`. */
function approval(revision: number): InboxItem {
  return {
    id: "a1b2c3d4-0000-4000-8000-000000000001",
    agentId: INVITES.agent.id,
    key: "0001",
    revision,
    version: INBOX_WIRE_VERSION,
    title: "Expire after 7 days?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: "e1b2c3d4-0000-4000-8000-000000000001",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Invites expire after 24 hours today.",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Approve" }, { label: "Decline" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 1_000,
      },
    ],
    postedAt: 1_000,
    updatedAt: 1_000,
  };
}

/** How the task's inbox sends a message on an item's thread. */
type MessageInbox = Parameters<typeof useTaskInbox>[0]["agents"]["messageInbox"];

/** A task of the window's, and the agent its items are posted by. */
type InvitedTask = typeof INVITES;

/** One item of the task's agent's, open and asking for an approval, at `revision`. */
function itemOn(held: InvitedTask, id: string, revision: number): InboxItem {
  return { ...approval(revision), id, agentId: held.agent.id };
}

/** The task's inbox as `useTaskInbox` holds it for the task, its agent among its own, its messages sent through `messageInbox`, which never answers where none is given. */
function useTaskInboxOf(
  held: InvitedTask,
  messageInbox: MessageInbox = () => new Promise(() => undefined),
): TaskInboxControl {
  return useTaskInbox({
    taskId: held.plan.id,
    shown: true,
    waiting: true,
    readerId: undefined,
    agents: {
      heldIds: [held.agent.id],
      answerInbox: () => new Promise(() => undefined),
      messageInbox,
      readInboxImage: () => new Promise(() => undefined),
      onRetryList: () => undefined,
    },
  });
}

/** A task's own inbox, followed as the Inbox page follows it, pushed as `items`, as it stands at each draw (`now`). */
async function liveTaskInbox(
  held: InvitedTask,
  items: readonly InboxItem[],
  messageInbox?: MessageInbox,
): Promise<{ readonly now: () => TaskInboxControl }> {
  leaveWindow();
  handInboxItems(feedOf({ [held.plan.id]: items }));
  let control: TaskInboxControl | undefined;

  function Probe(): null {
    useDraftsOwner(undefined);
    control = useTaskInboxOf(held, messageInbox);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Probe)))));
  await settle();

  return { now: () => control ?? assert.fail("the inbox is held") };
}

/** A task's own inbox, followed as the Inbox page follows it, pushed as `items`. */
async function taskInbox(held: InvitedTask, items: readonly InboxItem[]) {
  // Another window opening takes the focus from those before it.
  leaveWindow();
  handInboxItems(feedOf({ [held.plan.id]: items }));
  let control: TaskInboxControl | undefined;

  function Probe(): null {
    useDraftsOwner(undefined);
    control = useTaskInboxOf(held);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Probe)))));
  await settle();

  return control ?? assert.fail("the inbox is held");
}

test("a task's inbox carries its own outdated answers' words to the item as it now stands, and never touches another task's", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  const theirs = itemOn(BILLING, "b1b2c3d4-0000-4000-8000-000000000002", 1);
  const first = await taskInbox(INVITES, [mine]);
  act(() =>
    first.onDraft(mine, {
      choices: ["Approve"],
      values: [],
      note: "Only teammates",
      attachments: [],
    }),
  );
  const other = await taskInbox(BILLING, [theirs]);
  act(() => other.onDraft(theirs, { choices: [], values: [], note: "Weekly", attachments: [] }));

  const reposted = { ...mine, revision: 2 };
  const reread = await taskInbox(INVITES, [reposted]);
  assert.equal(reread.draftOf(reposted).note, "Only teammates", "the words outlast the post");
  assert.deepEqual(reread.draftOf(reposted).choices, [], "the outdated ask's pick is let go");
  const kept = await taskInbox(BILLING, [theirs]);
  assert.equal(kept.draftOf(theirs).note, "Weekly");
});

// Note that the regression this catches is Edit taking a refused reply that went to a Manager's chat too back into its box unticked, so sending it again would leave the chat out.
test("a refused reply sent to the chat too goes with broadcast, Edit takes it back into its box ticked, and sent again without the chat it goes under a key of its own", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  const sent: AgentInboxMessageParams[] = [];

  const inbox = await liveTaskInbox(INVITES, [mine], async (params) => {
    sent.push(params);

    return { failure: AGENT_CALL_FAILURE.UNANSWERED };
  });

  act(() =>
    inbox.now().onDraft(mine, { choices: [], values: [], note: "Ship it", attachments: [] }),
  );
  act(() => inbox.now().onAlsoSend(mine, true));
  act(() => inbox.now().onMessage(mine, inbox.now().draftOf(mine), { broadcast: true }));
  act(() => inbox.now().onAlsoSend(mine, false));
  await settle();

  assert.equal(sent[0]?.broadcast, true);
  const [refused] = inbox.now().undelivered;
  assert.equal(inbox.now().alsoSends.has(mine.id), false);
  act(() =>
    inbox.now().onEditUndelivered(mine, refused?.key ?? assert.fail("the reply stands refused")),
  );
  assert.equal(inbox.now().draftOf(mine).note, "Ship it");
  assert.equal(inbox.now().alsoSends.has(mine.id), true);

  // Note that the same words sent again without the chat are another reply, under a key of their own, since the service takes the refused one's key once.
  act(() => inbox.now().onMessage(mine, inbox.now().draftOf(mine), { broadcast: false }));
  await settle();
  assert.equal(sent[1]?.broadcast, undefined);
  assert.notEqual(sent[1]?.clientKey, sent[0]?.clientKey);
});

test("an entry storage holds in a shape no longer read is passed over, and the drafts beside it still stand", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      { accountId: null, place: { kind: "chat" }, text: "A box long removed" },
      {
        accountId: null,
        place: {
          kind: "inbox",
          taskId: INVITES.plan.id,
          agentId: INVITES.agent.id,
          itemId: mine.id,
        },
        text: "Only teammates",
        choices: ["Approve"],
        revision: 1,
      },
    ]),
  );
  const read = await taskInbox(INVITES, [mine]);
  assert.deepEqual(read.draftOf(mine).choices, ["Approve"]);
  assert.equal(read.draftOf(mine).note, "Only teammates");
});

test("a reader still holding an item's older revision leaves the answer carried to its newer one", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  const reposted = { ...mine, revision: 2 };
  const ahead = await taskInbox(INVITES, [reposted]);
  act(() =>
    ahead.onDraft(reposted, { choices: [], values: [], note: "Check guests", attachments: [] }),
  );

  await taskInbox(INVITES, [mine]);
  const caughtUp = await taskInbox(INVITES, [reposted]);
  assert.equal(caughtUp.draftOf(reposted).note, "Check guests");
});

test("a draft on an item the account's feed leaves out stands while the feed draws first, and goes only once the task's own read answers without the item", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  const older = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000004", 1);
  const first = await taskInbox(INVITES, [mine, older]);
  act(() =>
    first.onDraft(older, { choices: [], values: [], note: "Reply later", attachments: [] }),
  );

  // The feed holds only the newer item, as it leaves out one settled past its bound; the task's own read is still out.
  leaveWindow();
  const reads = handHostReads({ items: feedOf({ [INVITES.plan.id]: [mine] }) });
  let control: TaskInboxControl | undefined;

  function Probe(): null {
    useDraftsOwner(undefined);
    control = useTaskInboxOf(INVITES);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Probe)))));
  // Note that the feed draws once its rows reach its query.
  await vi.waitFor(() => assert.equal(control?.drawn, true));
  assert.equal(control?.draftOf(older).note, "Reply later", "the feed drawing first drops nothing");

  await act(async () =>
    reads.deliverHolders({
      [INBOX_SCOPE_KIND.TASK]: { [INVITES.plan.id]: { rows: [mine] } },
    }),
  );
  await vi.waitFor(() =>
    assert.equal(control?.draftOf(older).note, "", "the task's own read says the item is gone"),
  );
});

test("another item landing in the inbox leaves the answer being written on one as it was", async () => {
  const mine = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000001", 1);
  const first = await taskInbox(INVITES, [mine]);
  act(() =>
    first.onDraft(mine, { choices: [], values: [], note: "Only teammates", attachments: [] }),
  );

  const landed = itemOn(INVITES, "b1b2c3d4-0000-4000-8000-000000000003", 1);
  const reread = await taskInbox(INVITES, [landed, mine]);
  assert.equal(reread.draftOf(mine).note, "Only teammates");
  assert.equal(reread.draftOf(landed).note, "");
});

test("words another panel's window writes for a box reach this window's box as they are written", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  typeInComposer(app.container, "Fix login");
  await settle();

  // The other window's write, as storage hands it to this one.
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Fix logout")]),
  );
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "app.composerDrafts" }));
  });
  await settle();
  assert.equal(app.box(), "Fix logout");
});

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

test("an account's drafts moved from its address reach a window that read its id's before", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  await app.show(INVITES, { account: { email: DEAN.email } });
  typeInComposer(app.container, "Check the export");
  await settle();

  await app.show(INVITES, { account: DEAN });
  assert.equal(app.box(), "Check the export");
});

test("words another window writes for a box this window let go a moment before stand, in its box and in storage", async () => {
  const place = {
    kind: DRAFT_PLACE.AGENT,
    taskId: INVITES.plan.id,
    agentId: INVITES.agent.id,
  } as const;

  let held: { readonly box: DraftControl; readonly writer: DraftWriter } | undefined;

  function Box(): null {
    useDraftsOwner(DEAN);
    held = { box: useDraft(place), writer: useDraftWriter() };

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Box)))));
  const box = () => held ?? assert.fail("the box is drawn");
  act(() => box().box.update((was) => ({ ...was, text: "Fix login" })));
  leaveWindow();
  // The message sent lets the words go, and before the typing's pause ends the other window writes anew.
  act(() =>
    box().writer.drop(
      (each) => each.kind === DRAFT_PLACE.AGENT && each.agentId === INVITES.agent.id,
    ),
  );
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Fix logout")]),
  );
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "app.composerDrafts" }));
  });
  await settle();
  assert.equal(box().box.draft.text, "Fix logout");
  assert.deepEqual(keptWords(), ["Fix logout"]);
});

test("files attached in this window stay as its draft when another window lets the words beside them go", async () => {
  const notes = { name: "notes.md", mediaType: "text/plain", data: "IyBOb3Rlcw==" } as const;
  let composer: HeldComposer | undefined;

  function Box(): null {
    useDraftsOwner(DEAN);
    composer = useAgentComposer({
      sending: useOutbox(INVITES.agent.id),
      unsend: unsendOutbox,
      agentId: INVITES.agent.id,
      taskId: INVITES.plan.id,
      messages: [],
      send: outboxed(NEVER_ANSWERED),
    });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(windowRouter().provide(withQueryClient(createElement(Box)))));
  const box = () => composer ?? assert.fail("the box is drawn");
  act(() => box().updateHeld((now) => ({ ...now, text: "Review this" })));
  act(() => box().updateHeld((now) => ({ ...now, attachments: [...now.attachments, notes] })));

  // The other window, where the developer went, let the words go, which is all of the draft storage holds.
  leaveWindow();
  window.localStorage.setItem("app.composerDrafts", JSON.stringify([]));
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "app.composerDrafts" }));
  });
  await settle();
  assert.deepEqual([box().heldNow().text, box().held.attachments], ["", [notes]]);
});
