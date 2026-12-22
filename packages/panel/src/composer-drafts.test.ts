// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_STATUS,
  type AgentAttachment,
  type AgentSummary,
} from "@repo/features/agent-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import type {
  ComposerDraftPutParams,
  ComposerDraftRemoveParams,
} from "@repo/features/composer-draft-view";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import {
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import { agentTab } from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import { Clock, Context, Duration, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { act, createElement, Fragment, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  DRAFT_PLACE,
  type DraftControl,
  type DraftPlace,
  EMPTY_DRAFT,
  heldLines,
  keptLines,
  sentDraft,
  useDraft,
  useDraftsCloudSync,
  useDraftsOwner,
} from "./composer-drafts.js";
import { DesktopTasks } from "./desktop/desktop-tasks.js";
import { prefetchAgentPlaces } from "./desktop/pages-on-demand.js";

import { inboxBoard } from "./tasks/inbox-model.js";
import type { MessageSender } from "./tasks/use-agent-composer.js";
import { useInboxDraftsLetGo } from "./tasks/use-task-inbox.js";
import { NO_LOOKS } from "./tasks/use-task-looks.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import { stateWith } from "./testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  typeInComposer,
} from "./testing/composer.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";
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

interface DecliningPut {
  row: ComposerDraftLiveRow | undefined;
}

function cloudSyncHarness(
  account: { readonly id: string; readonly email: string },
  place: DraftPlace,
  workspaceId = "workspace-personal",
) {
  const puts: ComposerDraftPutParams[] = [];
  const removes: ComposerDraftRemoveParams[] = [];
  const cloudFiles = new Map<string, AgentAttachment>();
  const unreadable = new Set<string>();
  const fileReads: string[] = [];
  const declining: DecliningPut = { row: undefined };

  fakeActPort({
    [ACT_KIND.COMPOSER_DRAFT_FILE]: async ({ fileId }) => {
      fileReads.push(fileId);

      return unreadable.has(fileId)
        ? { failure: AGENT_CALL_FAILURE.NOT_FOUND }
        : (cloudFiles.get(fileId) ?? { failure: AGENT_CALL_FAILURE.NOT_FOUND });
    },
    [ACT_KIND.COMPOSER_DRAFT_PUT]: async (params) => {
      puts.push(params);

      if (declining.row !== undefined) return { draft: declining.row };

      const gone = params.files?.some((file) => !("data" in file) && !cloudFiles.has(file.id));

      if (gone === true) return { failure: AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT };

      const files = params.files?.map((file) => {
        if (!("data" in file)) return file.id;
        const id = `cloud-file-${cloudFiles.size + 1}`;
        cloudFiles.set(id, file);

        return id;
      });

      return {
        draft: {
          id: `cloud-${params.placeKey}`,
          workspaceId: params.workspaceId,
          placeKey: params.placeKey,
          place: params.place,
          text: params.text,
          choices: params.choices ?? null,
          values: params.values ?? null,
          steps: params.steps ?? null,
          press: params.press ?? null,
          revision: params.revision ?? null,
          ...(files === undefined
            ? undefined
            : {
                files: files.map((id) => ({
                  id,
                  name: cloudFiles.get(id)?.name ?? "",
                  mediaType: cloudFiles.get(id)?.mediaType ?? "",
                  byteCount: 5,
                })),
              }),
          updatedAt: params.updatedAt,
        },
      };
    },
    [ACT_KIND.COMPOSER_DRAFT_REMOVE]: async (params) => {
      removes.push(params);

      return { workspaceId: params.workspaceId, placeKey: params.placeKey };
    },
  });

  const agentId = "agentId" in place ? place.agentId : INVITES.agent.id;

  const collections = {
    agents: {
      get: (id: string) =>
        id === agentId
          ? {
              ...INVITES.agent,
              id: agentId,
              workspaceId,
            }
          : undefined,
    },
    tasks: {
      get: () => undefined,
    },
  };

  let latest: DraftControl | undefined;

  const Host = ({ asks }: { readonly asks: readonly InboxItem[] }) => {
    useDraftsOwner(account);
    // SAFETY: test stub provides the `get` lookup `useDraftsCloudSync` reads from `agents` and `tasks`.
    useDraftsCloudSync(account.id, collections as never);
    latest = useDraft(place);

    const board = useMemo(() => inboxBoard(asks, undefined, 0), [asks]);
    useInboxDraftsLetGo({ board, drawn: true, whole: undefined }, { taskId: undefined });

    return null;
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const showAsks = (asks: readonly InboxItem[]) => {
    act(() => {
      root.render(withQueryClient(createElement(Host, { asks })));
    });
  };

  showAsks([]);

  const deliver = (rows: readonly ComposerDraftLiveRow[]) => {
    act(() => {
      writeAppState(
        stateWith(
          {},
          {
            [LIVE_READ.COMPOSER_DRAFTS]: {
              [account.id]: { rows },
            },
          },
        ),
      );
    });
  };

  return {
    puts,
    removes,
    cloudFiles,
    unreadable,
    fileReads,
    declining,
    deliver,
    showAsks,
    draft: () => {
      if (latest === undefined) throw new Error("Draft harness did not mount.");

      return latest.draft;
    },
    update: (next: Parameters<DraftControl["update"]>[0]) => {
      act(() => {
        latest?.update(next);
      });
    },
  };
}

it.effect(
  "cloud sync sends a draft's pictures once, then keeps them by id, and lays in another device's",
  () =>
    Effect.gen(function* () {
      serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

      const place: DraftPlace = {
        kind: DRAFT_PLACE.AGENT,
        taskId: INVITES.plan.id,
        agentId: INVITES.agent.id,
      };

      const harness = cloudSyncHarness(DEAN, place);
      harness.update((was) => ({ ...was, text: "Like this [Picture 1] ", attachments: [PICTURE] }));
      yield* TestClock.adjust(Duration.millis(1600));
      yield* Effect.promise(settle);
      expect(harness.puts[0]?.files).toEqual([PICTURE]);

      harness.update((was) => ({ ...was, text: "Like this, please [Picture 1] " }));
      yield* TestClock.adjust(Duration.millis(1600));
      yield* Effect.promise(settle);
      expect(harness.puts).toHaveLength(2);
      expect(harness.puts[1]?.files).toEqual([{ id: "cloud-file-1" }]);

      const fromPhone = { ...PICTURE, name: "Picture 2", data: "cGhvbmU=" };
      harness.cloudFiles.set("phone-file", fromPhone);

      harness.deliver([
        {
          id: "draft-agent",
          workspaceId: "workspace-personal",
          placeKey: `agent:${INVITES.agent.id}`,
          place: {
            kind: COMPOSER_DRAFT_PLACE.AGENT,
            taskId: INVITES.plan.id,
            agentId: INVITES.agent.id,
          },
          text: "Like this [Picture 1] and this [Picture 2] ",
          choices: null,
          values: null,
          steps: null,
          press: null,
          revision: null,
          files: [
            { id: "cloud-file-1", name: "Picture 1", mediaType: "image/png", byteCount: 5 },
            { id: "phone-file", name: "Picture 2", mediaType: "image/png", byteCount: 5 },
          ],
          updatedAt: Date.now() + 10_000,
        },
      ]);

      yield* Effect.promise(() =>
        vi.waitFor(() => expect(harness.draft().attachments).toEqual([PICTURE, fromPhone])),
      );
      expect(harness.draft().text).toBe("Like this [Picture 1] and this [Picture 2] ");

      const third = { ...PICTURE, name: "Picture 3", data: "dGhpcmQ=" };
      harness.cloudFiles.delete("cloud-file-1");
      harness.update((was) => ({ ...was, attachments: [...was.attachments, third] }));
      yield* TestClock.adjust(Duration.millis(1600));
      yield* Effect.promise(settle);
      yield* TestClock.adjust(Duration.millis(1600));
      yield* Effect.promise(settle);

      expect(harness.puts.slice(2).map((put) => put.files)).toEqual([
        [{ id: "cloud-file-1" }, { id: "phone-file" }, third],
        [PICTURE, fromPhone, third],
      ]);
    }),
);

function phoneRow(files: readonly string[], updatedAt: number, text = ""): ComposerDraftLiveRow {
  return {
    id: "draft-agent",
    workspaceId: "workspace-personal",
    placeKey: `agent:${INVITES.agent.id}`,
    place: { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: INVITES.plan.id, agentId: INVITES.agent.id },
    text,
    choices: null,
    values: null,
    steps: null,
    press: null,
    revision: null,
    files: files.map((id) => ({ id, name: id, mediaType: "image/png", byteCount: 5 })),
    updatedAt,
  };
}

it.effect(
  "cloud sync lays in a file-only draft, fetches only missing files, keeps an unread one by id, and drops synced files on a remote clear",
  () =>
    Effect.gen(function* () {
      serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

      const place: DraftPlace = {
        kind: DRAFT_PLACE.AGENT,
        taskId: INVITES.plan.id,
        agentId: INVITES.agent.id,
      };

      const harness = cloudSyncHarness(DEAN, place);
      const first = { ...PICTURE, name: "phone-1", data: "b25l" };
      const second = { ...PICTURE, name: "phone-2", data: "dHdv" };
      harness.cloudFiles.set("phone-1", first);
      harness.cloudFiles.set("phone-2", second);
      harness.cloudFiles.set("phone-unread", PICTURE);
      harness.unreadable.add("phone-unread");

      harness.deliver([phoneRow(["phone-1", "phone-unread"], Date.now() + 10_000)]);
      yield* Effect.promise(() =>
        vi.waitFor(() => expect(harness.draft().attachments).toEqual([first])),
      );

      harness.update((was) => ({ ...was, text: "Note " }));
      yield* TestClock.adjust(Duration.millis(1600));
      yield* Effect.promise(settle);
      expect(harness.puts.at(-1)?.files).toEqual([{ id: "phone-1" }, { id: "phone-unread" }]);

      harness.deliver([phoneRow(["phone-1", "phone-2"], Date.now() + 20_000, "Note ")]);
      yield* Effect.promise(() =>
        vi.waitFor(() => expect(harness.draft().attachments).toEqual([first, second])),
      );
      expect(harness.fileReads).toEqual(["phone-1", "phone-unread", "phone-2"]);

      harness.deliver([]);
      yield* Effect.promise(settle);
      expect(harness.draft().attachments).toEqual([]);
    }),
);

it.effect("cloud sync keeps an unread file through a refused put", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

    const place: DraftPlace = {
      kind: DRAFT_PLACE.AGENT,
      taskId: INVITES.plan.id,
      agentId: INVITES.agent.id,
    };

    const harness = cloudSyncHarness(DEAN, place);
    const first = { ...PICTURE, name: "phone-1", data: "b25l" };
    harness.cloudFiles.set("phone-1", first);
    harness.cloudFiles.set("phone-unread", PICTURE);
    harness.unreadable.add("phone-unread");

    harness.deliver([phoneRow(["phone-1", "phone-unread"], Date.now() + 10_000)]);
    yield* Effect.promise(() =>
      vi.waitFor(() => expect(harness.draft().attachments).toEqual([first])),
    );

    harness.cloudFiles.delete("phone-1");
    harness.update((was) => ({ ...was, text: "Note " }));
    yield* TestClock.adjust(Duration.millis(1600));
    yield* Effect.promise(settle);
    yield* TestClock.adjust(Duration.millis(1600));
    yield* Effect.promise(settle);

    expect(harness.puts.map((put) => put.files)).toEqual([
      [{ id: "phone-1" }, { id: "phone-unread" }],
      [first, { id: "phone-unread" }],
    ]);

    harness.deliver([]);
    yield* Effect.promise(settle);
  }),
);

it.effect("cloud sync binds file ids only from a put the service applied", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

    const place: DraftPlace = {
      kind: DRAFT_PLACE.AGENT,
      taskId: INVITES.plan.id,
      agentId: INVITES.agent.id,
    };

    const harness = cloudSyncHarness(DEAN, place);
    const mine = { ...PICTURE, data: "bWluZQ==" };
    harness.declining.row = phoneRow(["theirs"], Date.now() + 60_000, "Theirs [theirs]");
    harness.update((was) => ({ ...was, text: "Mine [Picture 1] ", attachments: [mine] }));
    yield* TestClock.adjust(Duration.millis(1600));
    yield* Effect.promise(settle);

    harness.declining.row = undefined;
    harness.update((was) => ({ ...was, text: "Mine, still [Picture 1] " }));
    yield* TestClock.adjust(Duration.millis(1600));
    yield* Effect.promise(settle);

    expect(harness.puts.map((put) => put.files)).toEqual([[mine], [mine]]);
  }),
);

it.effect("cloud sync debounces agent draft puts and flushes immediately on blur", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

    const place: DraftPlace = {
      kind: DRAFT_PLACE.AGENT,
      taskId: INVITES.plan.id,
      agentId: INVITES.agent.id,
    };

    const harness = cloudSyncHarness(DEAN, place);

    harness.update((was) => ({ ...was, text: "First" }));
    harness.update((was) => ({ ...was, text: "First edit" }));
    yield* TestClock.adjust(Duration.millis(500));
    yield* Effect.promise(settle);
    expect(harness.puts).toHaveLength(0);

    yield* TestClock.adjust(Duration.millis(1100));
    yield* Effect.promise(settle);
    expect(harness.puts).toHaveLength(1);
    expect(harness.puts[0]).toMatchObject({
      workspaceId: "workspace-personal",
      placeKey: `agent:${INVITES.agent.id}`,
      place,
      text: "First edit",
    });

    harness.update((was) => ({ ...was, text: "Flushed on blur" }));
    expect(harness.puts).toHaveLength(1);
    leaveWindow();
    yield* Effect.promise(settle);
    expect(harness.puts).toHaveLength(2);
    expect(harness.puts[1]?.text).toBe("Flushed on blur");
  }),
);

it.effect(
  "cloud sync merges live read rows by LWW and clears drafts deleted on another device",
  () =>
    Effect.gen(function* () {
      serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

      const place: DraftPlace = {
        kind: DRAFT_PLACE.INBOX,
        taskId: INVITES.plan.id,
        agentId: INVITES.agent.id,
        itemId: "item-1",
      };

      const harness = cloudSyncHarness(DEAN, place);
      const future = Date.now() + 10_000;

      const remoteRow: ComposerDraftLiveRow = {
        id: "draft-inbox-1",
        workspaceId: "workspace-personal",
        placeKey: "inbox:item-1",
        place: {
          kind: COMPOSER_DRAFT_PLACE.INBOX,
          taskId: INVITES.plan.id,
          agentId: INVITES.agent.id,
          itemId: "item-1",
        },
        text: "From phone",
        choices: ["Ship"],
        values: [{ label: "Env", value: "prod" }],
        steps: [0],
        press: INBOX_REPLY.APPROVED,
        revision: 3,
        updatedAt: future,
      };

      harness.deliver([remoteRow]);
      yield* Effect.promise(settle);

      expect(harness.draft()).toMatchObject({
        text: "From phone",
        choices: ["Ship"],
        values: [{ label: "Env", value: "prod" }],
        steps: [0],
        press: INBOX_REPLY.APPROVED,
        revision: 3,
      });

      harness.deliver([{ ...remoteRow, text: "Stale older edit", updatedAt: future - 5_000 }]);
      yield* Effect.promise(settle);
      expect(harness.draft().text).toBe("From phone");

      harness.deliver([]);
      yield* Effect.promise(settle);
      expect(harness.draft().text).toBe("");
      expect(harness.draft().choices).toEqual([]);
      expect(harness.draft().press).toBeUndefined();
    }),
);

it.effect("clearing a synced draft cancels pending puts and sends remove immediately", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

    const place: DraftPlace = {
      kind: DRAFT_PLACE.AGENT,
      taskId: INVITES.plan.id,
      agentId: INVITES.agent.id,
    };

    const harness = cloudSyncHarness(DEAN, place);

    harness.update((was) => ({ ...was, text: "Draft to send" }));
    yield* TestClock.adjust(Duration.millis(400));
    harness.update(() => EMPTY_DRAFT);
    yield* TestClock.adjust(Duration.millis(2000));
    yield* Effect.promise(settle);

    expect(harness.puts).toHaveLength(0);
    expect(harness.removes).toHaveLength(1);
    expect(harness.removes[0]).toMatchObject({
      workspaceId: "workspace-personal",
      placeKey: `agent:${INVITES.agent.id}`,
    });
  }),
);

it.effect("browser notes stay local-only", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));

    const browserPlace: DraftPlace = {
      kind: DRAFT_PLACE.BROWSER_NOTE,
      agentId: INVITES.agent.id,
      tabId: "tab-1",
    };

    const browserHarness = cloudSyncHarness(DEAN, browserPlace);
    browserHarness.update((was) => ({ ...was, text: "Local browser note" }));
    yield* TestClock.adjust(Duration.millis(2000));
    yield* Effect.promise(settle);
    expect(browserHarness.puts).toHaveLength(0);
    expect(browserHarness.removes).toHaveLength(0);
  }),
);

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

const THREAD_PLACE = {
  kind: DRAFT_PLACE.AGENT,
  taskId: null,
  agentId: "manager-1",
  thread: "thread-1",
} as const;

function pickedOnPhone(text: string, updatedAt: number): ComposerDraftLiveRow {
  return {
    ...phoneRow([], updatedAt, text),
    placeKey: "agent:manager-1:thread-1",
    place: { ...THREAD_PLACE, kind: COMPOSER_DRAFT_PLACE.AGENT },
    choices: ["No"],
    revision: 1,
  };
}

it.effect("an ask answered on the phone never has this window save its words again", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));
    const harness = cloudSyncHarness(DEAN, THREAD_PLACE);
    harness.showAsks([THREAD_ASK]);
    harness.deliver([pickedOnPhone("No special handling", 5_000)]);
    expect(harness.draft()).toMatchObject({ text: "No special handling", choices: ["No"] });

    harness.showAsks([{ ...THREAD_ASK, status: INBOX_STATUS.ANSWERED }]);
    yield* TestClock.adjust(Duration.millis(1600));
    leaveWindow();
    yield* Effect.promise(settle);
    expect(harness.draft()).toMatchObject({ text: "No special handling", choices: [] });
    expect([harness.puts, harness.removes]).toEqual([[], []]);

    harness.deliver([]);
    expect(harness.draft().text).toBe("");
  }),
);

it.effect("picks alone under an answered ask are removed only as this window read them", () =>
  Effect.gen(function* () {
    serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));
    const harness = cloudSyncHarness(DEAN, THREAD_PLACE);
    harness.showAsks([THREAD_ASK]);
    harness.deliver([pickedOnPhone("", 5_000)]);
    harness.showAsks([{ ...THREAD_ASK, status: INBOX_STATUS.ANSWERED }]);
    yield* Effect.promise(settle);

    expect(harness.puts).toEqual([]);
    expect(harness.removes.map(({ updatedAt }) => updatedAt)).toEqual([5_000]);
  }),
);

it.effect(
  "a send clears the draft another device saved with its clock ahead, and the next draft is stamped after it",
  () =>
    Effect.gen(function* () {
      serveEffectsOn(Context.make(Clock.Clock, yield* Clock.Clock));
      const harness = cloudSyncHarness(DEAN, THREAD_PLACE);
      const ahead = Date.now() + 10_000;
      const row = pickedOnPhone("No special handling", ahead);
      harness.deliver([row]);

      let sentAt = 0;
      act(() => {
        sentAt = sentDraft(THREAD_PLACE)?.updatedAt ?? 0;
      });
      expect(sentAt).toBeGreaterThan(ahead);
      harness.deliver([{ ...row }]);
      expect(harness.draft().text).toBe("");

      harness.update((was) => ({ ...was, text: "One more thing" }));
      leaveWindow();
      yield* Effect.promise(settle);
      expect(harness.puts.map(({ text }) => text)).toEqual(["One more thing"]);
      expect(harness.puts[0]?.updatedAt).toBeGreaterThan(sentAt);
    }),
);
