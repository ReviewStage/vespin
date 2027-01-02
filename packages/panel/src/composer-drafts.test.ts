// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_ATTACHMENT_TYPE, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION, type InboxItem } from "@repo/features/inbox-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { keepDraftFiles, readDraftFiles } from "@repo/host/browser-drafts";
import { agentTab } from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import { Clock, Context, Effect, Schema } from "effect";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { act, createElement, Fragment, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  type AccountLines,
  DRAFT_PLACE,
  type DraftControl,
  type DraftPlace,
  EMPTY_DRAFT,
  heldLines,
  keptLines,
  useDraft,
  useDraftsOwner,
} from "./composer-drafts.js";
import { DesktopTasks } from "./desktop/desktop-tasks.js";
import { prefetchAgentPlaces } from "./desktop/pages-on-demand.js";

import { inboxBoard } from "./tasks/inbox-model.js";
import type { MessageSender } from "./tasks/use-agent-composer.js";
import { useInboxDraftsLetGo } from "./tasks/use-task-inbox.js";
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

beforeAll(() => prefetchAgentPlaces());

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
  vi.unstubAllGlobals();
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

    await act(async () =>
      root.render(
        windowRouter().provide(
          withQueryClient(
            createElement(
              Fragment,
              null,
              createElement(SignedIn, { account }),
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

  return {
    container,
    show,
    box: () => composerEditor(container).textContent,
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

test("a draft outlasts a reload of the window", async () => {
  const before = openWindow();
  await before.show(INVITES);
  typeInComposer(before.container, "Expire invites after a week");
  await settle();
  closeWindow();

  const after = openWindow();
  await after.show(INVITES);
  assert.equal(after.box(), "Expire invites after a week");
});

function draftHolder(account: Identity | undefined, place: DraftPlace) {
  let latest: DraftControl | undefined;

  const Holder = () => {
    useDraftsOwner(account);
    latest = useDraft(place);

    return null;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(windowRouter().provide(withQueryClient(createElement(Holder)))));

  return {
    draft: () => latest?.draft ?? EMPTY_DRAFT,
    update: (next: Parameters<DraftControl["update"]>[0]) => act(() => latest?.update(next)),
  };
}

function keepsFiles(): void {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
}

const PICTURE = {
  name: "Picture 1",
  mediaType: AGENT_ATTACHMENT_TYPE.PNG,
  data: "aGVsbG8=",
} as const;

const REPLY_PLACE: DraftPlace = {
  kind: DRAFT_PLACE.AGENT,
  taskId: INVITES.plan.id,
  agentId: INVITES.agent.id,
  thread: "message-root",
};

const CHAT_PLACE: DraftPlace = {
  kind: DRAFT_PLACE.AGENT,
  taskId: BILLING.plan.id,
  agentId: BILLING.agent.id,
};

async function reopenedWithFiles(account: Identity | undefined) {
  closeWindow();
  const reply = draftHolder(account, REPLY_PLACE);
  const chat = draftHolder(account, CHAT_PLACE);
  await vi.waitFor(() => expect(chat.draft().attachments).toEqual([PICTURE]));

  return reply;
}

test("a draft's pictures outlast a reload of the window, and go once it is sent", async () => {
  keepsFiles();
  draftHolder(DEAN, CHAT_PLACE).update((was) => ({ ...was, attachments: [PICTURE] }));
  const before = draftHolder(DEAN, REPLY_PLACE);
  before.update((was) => ({ ...was, text: "Like this [Picture 1] ", attachments: [PICTURE] }));
  await settle();

  const after = await reopenedWithFiles(DEAN);
  expect(after.draft()).toMatchObject({ text: "Like this [Picture 1] ", attachments: [PICTURE] });

  after.update(() => EMPTY_DRAFT);
  await settle();

  const sent = await reopenedWithFiles(DEAN);
  expect(sent.draft().attachments).toEqual([]);
});

test("signing out forgets the pictures its drafts held", async () => {
  keepsFiles();
  draftHolder(DEAN, REPLY_PLACE).update((was) => ({ ...was, attachments: [PICTURE] }));
  await settle();
  closeWindow();
  const out = draftHolder(DEAN, REPLY_PLACE);
  await vi.waitFor(() => expect(out.draft().attachments).toEqual([PICTURE]));

  draftHolder(undefined, REPLY_PLACE);
  await settle();
  draftHolder(DEAN, CHAT_PLACE).update((was) => ({ ...was, attachments: [PICTURE] }));
  await settle();

  const back = await reopenedWithFiles(DEAN);
  expect(back.draft().attachments).toEqual([]);
});

test("a draft sent before its pictures are read does not get them back", async () => {
  keepsFiles();
  draftHolder(DEAN, CHAT_PLACE).update((was) => ({ ...was, attachments: [PICTURE] }));
  draftHolder(DEAN, REPLY_PLACE).update((was) => ({
    ...was,
    text: "Like this [Picture 1] ",
    attachments: [PICTURE],
  }));
  await settle();
  closeWindow();
  draftHolder(DEAN, REPLY_PLACE).update(() => EMPTY_DRAFT);

  const sent = await reopenedWithFiles(DEAN);
  expect(sent.draft().attachments).toEqual([]);
});

test("a draft's pictures follow it from the account's email to its id", async () => {
  keepsFiles();
  const byEmail = { email: DEAN.email };
  draftHolder(byEmail, CHAT_PLACE).update((was) => ({ ...was, attachments: [PICTURE] }));
  draftHolder(byEmail, REPLY_PLACE).update((was) => ({
    ...was,
    text: "Like this [Picture 1] ",
    attachments: [PICTURE],
  }));
  await settle();

  const after = await reopenedWithFiles(DEAN);
  expect(after.draft().attachments).toEqual([PICTURE]);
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

function keptIds(key: string): AccountLines<{ readonly id: string }> {
  return keptLines<{ readonly id: string }, { readonly id: string }>({
    key,
    kept: Schema.Struct({ id: Schema.String }),
    toKept: (line) => line,
    fromKept: (kept) => kept,
    idOf: (kept) => kept.id,
  });
}

test("a window that read kept lines before another let them go never writes them back as it adds its own", () => {
  const key = "app.testKeptLinesStale";

  const lines = keptIds(key);
  const ada = { id: "account-ada", email: "ada@acme.test" };
  signedIn(ada);
  lines.set(() => [{ id: "sent" }]);
  assert.deepEqual(lines.store.state, [{ id: "sent" }]);

  window.localStorage.setItem(key, "[]");
  lines.set((now) => [...now, { id: "new" }]);

  signedIn(ada);
  assert.deepEqual(lines.store.state, [{ id: "new" }]);
});

test("kept lines are parsed again only once another window changes them, and a refused write leaves the stored ones", () => {
  const key = "app.testKeptLinesParsed";
  const lines = keptIds(key);
  signedIn({ id: "account-ada", email: "ada@acme.test" });

  const parse = vi.spyOn(JSON, "parse");
  const parsed = () => parse.mock.calls.filter(([text]) => text.includes("account-ada")).length;

  lines.set(() => [{ id: "one" }]);
  lines.set((now) => [...now, { id: "two" }]);
  assert.deepEqual(lines.store.state, [{ id: "one" }, { id: "two" }]);
  assert.equal(parsed(), 0);

  const elsewhere = JSON.stringify([{ accountId: "account-ada", line: { id: "elsewhere" } }]);
  window.localStorage.setItem(key, elsewhere);
  window.dispatchEvent(new StorageEvent("storage", { key }));
  assert.deepEqual(lines.store.state, [{ id: "elsewhere" }]);
  assert.equal(parsed(), 1);

  const refused = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });

  lines.set((now) => [...now, { id: "refused" }]);
  assert.deepEqual(lines.store.state, [{ id: "elsewhere" }]);
  assert.equal(window.localStorage.getItem(key), elsewhere);

  refused.mockRestore();
  lines.set((now) => [...now, { id: "three" }]);
  assert.deepEqual(lines.store.state, [{ id: "elsewhere" }, { id: "three" }]);
  assert.equal(parsed(), 1);
});

test("a draft is its account's: another signing in on the same Mac meets none of it, and its writer finds it again", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  typeInComposer(app.container, "Expire invites after a week");
  await settle();

  await app.show(INVITES, { account: SAM });
  assert.equal(app.box(), "");
  closeWindow();

  const relaunched = openWindow();
  await relaunched.show(INVITES, { account: SAM });
  assert.equal(relaunched.box(), "", "nor after a relaunch");
  await relaunched.show(INVITES, { account: DEAN });
  assert.equal(relaunched.box(), "Expire invites after a week");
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

test("another window's words reach this one as its member returns to it, never while both stand open", async () => {
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });

  const elsewhere = JSON.stringify([
    keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Typed in the other window"),
  ]);

  window.localStorage.setItem("app.composerDrafts", elsewhere);
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "app.composerDrafts" }));
  });
  await settle();
  expect(app.box()).toBe("");

  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
  expect(app.box()).toBe("Typed in the other window");

  window.localStorage.setItem("app.composerDrafts", "[]");
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await settle();
  expect(app.box(), "sent from the other window").toBe("");
});

test("a draft an earlier build synced still opens on the device that holds it", async () => {
  window.localStorage.setItem(
    "app.composerDrafts",
    JSON.stringify([
      {
        ...keptEntry(DEAN.id, INVITES.plan.id, INVITES.agent.id, "Expire invites"),
        updatedAt: 5_000,
        synced: true,
      },
    ]),
  );
  const app = openWindow();
  await app.show(INVITES, { account: DEAN });
  expect(app.box()).toBe("Expire invites");
});

function keptBy(accountId: string, place: DraftPlace, text: string) {
  return JSON.stringify([{ accountId, place, text }]);
}

test("a window its member returns to holds the files another window put on a draft, and lets go those it sent", async () => {
  keepsFiles();
  const held = draftHolder(DEAN, REPLY_PLACE);
  const alone = draftHolder(DEAN, CHAT_PLACE);
  await act(async () => {
    await readDraftFiles(DEAN.id);
  });

  const text = "Like this [Picture 1] ";
  window.localStorage.setItem("app.composerDrafts", keptBy(DEAN.id, REPLY_PLACE, text));
  await keepDraftFiles(DEAN.id, JSON.stringify(REPLY_PLACE), [PICTURE], false);
  await keepDraftFiles(DEAN.id, JSON.stringify(CHAT_PLACE), [PICTURE], true);

  const returned = () =>
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

  returned();
  expect(held.draft()).toEqual(EMPTY_DRAFT);
  await vi.waitFor(() => expect(held.draft().text).toBe(text));
  expect(held.draft().attachments).toEqual([PICTURE]);
  expect(alone.draft().attachments).toEqual([PICTURE]);

  window.localStorage.setItem("app.composerDrafts", "[]");
  await keepDraftFiles(DEAN.id, JSON.stringify(REPLY_PLACE), [], false);
  await keepDraftFiles(DEAN.id, JSON.stringify(CHAT_PLACE), [], false);
  returned();
  await vi.waitFor(() => expect(held.draft()).toEqual(EMPTY_DRAFT));
  expect(alone.draft()).toEqual(EMPTY_DRAFT);
});

const THREAD_ASK: InboxItem = {
  id: "ask-1",
  agentId: "manager-1",
  chatThread: "thread-1",
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Handle Managers apart?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  thread: [],
  postedAt: 1_000,
  updatedAt: 1_000,
};

test("an ask answered elsewhere lets a draft's picks go and keeps its words", () => {
  const place: DraftPlace = {
    kind: DRAFT_PLACE.AGENT,
    taskId: null,
    agentId: THREAD_ASK.agentId,
    thread: "thread-1",
  };

  const held = draftHolder(DEAN, place);
  held.update((was) => ({ ...was, text: "No special handling", choices: ["No"], revision: 1 }));

  const Asks = ({ item }: { readonly item: InboxItem }) => {
    const board = useMemo(() => inboxBoard([item], undefined, 0), [item]);
    useInboxDraftsLetGo({ board, drawn: true, whole: undefined }, { taskId: undefined });

    return null;
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const show = (item: InboxItem) =>
    act(() => root.render(withQueryClient(createElement(Asks, { item }))));

  show(THREAD_ASK);
  expect(held.draft()).toMatchObject({ text: "No special handling", choices: ["No"] });

  show({ ...THREAD_ASK, status: INBOX_STATUS.ANSWERED });
  expect(held.draft()).toMatchObject({ text: "No special handling", choices: [] });

  show(THREAD_ASK);
  held.update((was) => ({ ...was, choices: ["No"], revision: 1 }));
  leaveWindow();
  window.localStorage.setItem("app.composerDrafts", "[]");
  show({ ...THREAD_ASK, status: INBOX_STATUS.ANSWERED });
  leaveWindow();
  expect(keptWords(), "sent with its answer from another window").toEqual([]);
});
