// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  PRODUCT_PALETTE_FILTER,
  PRODUCT_PALETTE_KIND,
  PRODUCT_SURFACE_EVENT,
} from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
} from "@repo/features/message-search-live";
import {
  IDLE_TASKS_VIEW,
  type ListedTasksView,
  TASK_SEARCH_PAUSE_MILLIS,
  TASKS_READ,
} from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { QUERY_ROOT } from "../query-keys.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import {
  appWindowAt,
  drawAppWindow,
  layAppState,
  letAppWindowGo,
  settleWindow,
  stepAppWindowBack,
} from "../testing/app-window.js";
import { advanceFakeTimers, testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PHONE = { width: 390, height: 844 } as const;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const TASKS = [
  { id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10", name: "Ship the importer" },
  { id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", name: "Fix the sign-in loop" },
] as const;

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [ACME],
  tasks: TASKS.map(({ id, name }) => ({
    id,
    workspaceId: ACME.id,
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    agents: { total: 0, working: 0, pullRequestTotal: 0 },
  })),
};

function recentNames(): readonly string[] {
  const group = [...document.querySelectorAll('[role="group"]')].find((each) => {
    const label = each.getAttribute("aria-labelledby");

    return label !== null && document.getElementById(label)?.textContent?.startsWith("Recent");
  });

  return [...(group?.querySelectorAll('[role="option"]') ?? [])].map(
    (row) => TASKS.find(({ name }) => row.textContent?.startsWith(name))?.name ?? "",
  );
}

beforeEach(() => {
  installScrollIntoView();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);

  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, PHONE.width, PHONE.height),
  );

  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("a palette kept closed while tasks are opened lists them as recent, newest first, once it opens", async () => {
  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_SELECT) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      const { taskId } = request.payload;
      void layAppState((now) => ({ tasks: { ...now.tasks, activeTaskId: taskId } }));

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
    },
  });

  handState({}, { tasks: LISTED });
  const visit = await drawAppWindow();

  for (const { id } of TASKS) await visit(`/${ACME.slug}/task/${id}`);

  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });

  await settleWindow();

  assert.deepEqual(recentNames(), TASKS.map(({ name }) => name).toReversed());
});

function paletteDrawn(): Element | null {
  return document.querySelector('[role="dialog"][aria-label="Command palette"]');
}

function readsWatched(): number {
  return testQueryClientNow()
    .getQueryCache()
    .getAll()
    .reduce((count, query) => count + query.getObserversCount(), 0);
}

function featuresWatched(): number {
  return (
    testQueryClientNow()
      .getQueryCache()
      .find({ queryKey: [QUERY_ROOT.EARLY_ACCESS_FEATURES] })
      ?.getObserversCount() ?? 0
  );
}

test("a closed palette draws nothing and watches no read, and what it ran still asks after it is gone", async () => {
  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_SELECT) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      const { taskId } = request.payload;
      void layAppState((now) => ({ tasks: { ...now.tasks, activeTaskId: taskId } }));

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
    },
  });

  const [open] = LISTED.tasks;

  if (open === undefined) throw new Error("a task is listed");
  const working = { ...open, agents: { total: 1, working: 1, pullRequestTotal: 0 } };

  handState(
    {},
    {
      tasks: { ...LISTED, tasks: [working] },
      [LIVE_READ.HELD_TASK]: {
        [open.id]: { rows: { task: { ...working, description: { body: "", assumptions: [] } } } },
      },
    },
  );
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/task/${open.id}`);

  const look = () => ({
    drawn: paletteDrawn() !== null,
    reads: readsWatched(),
    features: featuresWatched(),
  });

  const closed = look();
  expect(closed).toMatchObject({ drawn: false, features: 0 });

  const press = async () => {
    act(() => {
      runAppCommand(APP_COMMAND.COMMAND_PALETTE);
    });
    await settleWindow();
  };

  await press();
  expect(look()).toMatchObject({ drawn: true, features: 1 });
  expect(readsWatched()).toBeGreaterThan(closed.reads);

  act(() => {
    paletteDrawn()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await settleWindow();
  expect(look()).toEqual(closed);

  await press();
  chooseFilter("Commands");
  await searched(typeInPalette, "cancel task");
  pressNamed("Cancel task");
  await settleWindow();

  expect(paletteDrawn()).toBeNull();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("agent");
});

function filterLabels(): readonly string[] {
  const bar = document.querySelector('[role="radiogroup"][aria-label="Filter"]');

  return [...(bar?.querySelectorAll('[role="radio"]') ?? [])].map(
    (chip) => chip.textContent?.trim() ?? "",
  );
}

test("desktop command palette orders filters by usage, keeps This task beside Tasks, and emits privacy-safe pick telemetry", async () => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1280, 800),
  );

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.TASKS_SELECT) {
        const { taskId } = request.payload;
        void layAppState((now) => ({ tasks: { ...now.tasks, activeTaskId: taskId } }));

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({}, { tasks: LISTED });
  const visit = await drawAppWindow();

  const counted: Array<{ readonly name: string; readonly properties: unknown }> = [];
  vi.spyOn(appPlatform(), "recordSurfaceEvent").mockImplementation((name, properties) => {
    counted.push({ name, properties });
  });

  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  await settleWindow();

  expect(filterLabels()).toEqual([
    "All",
    "Agents",
    "Inbox",
    "Messages",
    "Commands",
    "Settings",
    "Automations",
    "Tasks",
    "People",
    "Files",
  ]);

  const firstTaskOption = [...document.querySelectorAll('[role="option"]')].find((row) =>
    row.textContent?.includes(TASKS[0].name),
  );

  expect(firstTaskOption).toBeDefined();

  act(() => {
    firstTaskOption?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settleWindow();

  expect(
    counted.filter((event) => event.name === PRODUCT_SURFACE_EVENT.COMMAND_PALETTE_PICK),
  ).toEqual([
    {
      name: PRODUCT_SURFACE_EVENT.COMMAND_PALETTE_PICK,
      properties: {
        palette_kind: PRODUCT_PALETTE_KIND.TASKS,
        palette_filter: PRODUCT_PALETTE_FILTER.ALL,
        had_query: false,
      },
    },
  ]);

  await visit(`/${ACME.slug}/task/${TASKS[0].id}`);

  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  await settleWindow();

  expect(filterLabels()).toEqual([
    "All",
    "Agents",
    "Inbox",
    "Messages",
    "Commands",
    "Settings",
    "Automations",
    "Tasks",
    "This task",
    "People",
    "Files",
  ]);
});

const MESSAGE_HIT: MessageSearchHit = {
  rank: 0,
  kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
  field: MESSAGE_SEARCH_FIELD.MESSAGE,
  id: "message-1",
  placeId: "agent-release",
  placeName: "Release Manager",
  workspaceId: ACME.id,
  agentId: "agent-release",
  chatId: "chat-1",
  threadRoot: null,
  itemId: null,
  taskId: null,
  taskNumber: null,
  authorKind: null,
  authorUserId: null,
  authorName: "Release Manager",
  at: 1,
  snippet: "the flaky deploy check passed on retry",
  marks: [[4, 16]],
};

const MESSAGE_HITS: readonly MessageSearchHit[] = [
  {
    ...MESSAGE_HIT,
    context: {
      before: "the deploy went red twice overnight",
      after: "merging once the last check lands",
    },
  },
  { ...MESSAGE_HIT, rank: 1, id: "message-2", chatId: "chat-2", snippet: "flaky again today" },
  {
    ...MESSAGE_HIT,
    rank: 2,
    id: "task-1",
    kind: MESSAGE_SEARCH_KIND.TASK,
    field: MESSAGE_SEARCH_FIELD.DESCRIPTION,
    placeId: TASKS[1].id,
    placeName: TASKS[1].name,
    agentId: null,
    chatId: null,
    taskId: TASKS[1].id,
    taskNumber: 17,
    authorName: null,
    snippet: "the deploy job is flaky when two previews start",
    marks: [[18, 23]],
  },
  {
    ...MESSAGE_HIT,
    rank: 3,
    id: "message-4",
    placeId: "agent-ops",
    placeName: "Ops Manager",
    agentId: "agent-ops",
    chatId: "chat-4",
    snippet: "a flaky runner",
  },
];

function typeInPalette(text: string): void {
  const field = document.querySelector<HTMLInputElement>('[role="dialog"] input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  if (field === null || setter === undefined) throw new Error("the palette's field is drawn");
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function groupsShown(): readonly { readonly heading: string; readonly rows: readonly string[] }[] {
  return [...document.querySelectorAll('[role="group"]')].map((group) => {
    const label = group.getAttribute("aria-labelledby");

    return {
      heading: (label === null ? null : document.getElementById(label)?.textContent) ?? "",
      rows: [...group.querySelectorAll('[role="option"]')].map((row) => row.textContent ?? ""),
    };
  });
}

function chooseFilter(label: string): void {
  const chip = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (each) => each.textContent?.trim() === label && !each.hasAttribute("disabled"),
  );

  act(() => chip?.click());
}

interface MessagePalette {
  readonly asked: readonly unknown[];
  readonly selected: readonly string[];
  readonly counted: readonly { readonly name: string; readonly properties: unknown }[];
}

async function searchMessagesInPalette(hits: readonly MessageSearchHit[]): Promise<MessagePalette> {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1280, 800),
  );

  const asked: unknown[] = [];
  const selected: string[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_MESSAGE_SEARCH) {
        asked.push(request.payload);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { hits } });
      }

      if (request.kind === ACT_KIND.TASKS_SELECT) {
        selected.push(request.payload.taskId);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({}, { tasks: LISTED, settings: appSettingsWire(settingsView({})) });
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}`);

  const counted: Array<{ readonly name: string; readonly properties: unknown }> = [];
  vi.spyOn(appPlatform(), "recordSurfaceEvent").mockImplementation((name, properties) => {
    counted.push({ name, properties });
  });

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  typeInPalette("flaky");

  await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);

  vi.useRealTimers();
  await settleWindow();

  return { asked, selected, counted };
}

test("message hits show three in All and every place in Messages, open their task, and count no words", async () => {
  const { asked, selected, counted } = await searchMessagesInPalette(MESSAGE_HITS);

  expect(asked).toEqual([
    { query: "flaky", workspaceId: ACME.id, kept: true },
    { query: "flaky", workspaceId: ACME.id },
  ]);

  expect(groupsShown().find((group) => group.heading === "Messages")?.rows).toEqual([
    expect.stringContaining("the flaky deploy check passed on retry"),
    expect.stringContaining("flaky again today"),
    expect.stringContaining("the deploy job is flaky when two previews start"),
    "See all results",
  ]);

  chooseFilter("Messages");
  await settleWindow();

  expect(groupsShown().map((group) => group.heading || group.rows.join())).toEqual(["Messages"]);

  expect(groupsShown().flatMap((group) => group.rows)).toEqual([
    expect.stringMatching(/^Release Managerthe flaky deploy/u),
    expect.stringMatching(/^Release Managerflaky again/u),
    expect.stringContaining(`Description · ACME-17 ${TASKS[1].name}`),
    expect.stringContaining("Release Manager · Ops Manager"),
    "See all results",
  ]);

  const marked = document.querySelector('[role="option"] mark');
  expect(marked?.textContent).toBe("flaky deploy");

  const taskHit = [...document.querySelectorAll('[role="option"]')].find((row) =>
    row.textContent?.startsWith("Description"),
  );

  act(() => {
    taskHit?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settleWindow();

  expect(
    counted.filter((event) => event.name === PRODUCT_SURFACE_EVENT.COMMAND_PALETTE_PICK),
  ).toEqual([
    {
      name: PRODUCT_SURFACE_EVENT.COMMAND_PALETTE_PICK,
      properties: {
        palette_kind: PRODUCT_PALETTE_KIND.MESSAGES,
        palette_filter: PRODUCT_PALETTE_FILTER.MESSAGES,
        had_query: true,
      },
    },
  ]);

  expect(selected).toEqual([TASKS[1].id]);
});

function pressNamed(name: string): void {
  const pressed = [
    ...document.querySelectorAll<HTMLElement>("button, [role='option'], [role='radio']"),
  ].find(
    (each) =>
      each.getAttribute("aria-label")?.startsWith(name) === true ||
      each.textContent?.trim() === name,
  );

  if (pressed === undefined) throw new Error(`nothing named ${name} to press`);
  act(() => {
    pressed.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

interface SearchShown {
  readonly at: string | undefined;
  readonly typed: string | undefined;
  readonly lit: readonly string[];
  readonly sort: string | undefined;
  readonly top: number | undefined;
  readonly heads: readonly string[];
  readonly around: readonly string[];
}

function searchShown(): SearchShown {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Search messages"]');
  const sort = document.querySelector('[aria-label="Sort"] [role="radio"][aria-checked="true"]');

  return {
    at: appWindowAt(),
    typed: field?.value,
    lit: [...document.querySelectorAll('[data-lit="true"]')].map((chip) => chip.textContent ?? ""),
    sort: sort?.textContent ?? undefined,
    top: document.querySelector(".ui-collection-page-scroll")?.scrollTop,
    heads: [...document.querySelectorAll(".ui-list-row-title")].map(
      (head) => head.textContent ?? "",
    ),
    around: [...document.querySelectorAll(".ui-context-line")].map(
      (line) => line.textContent ?? "",
    ),
  };
}

test("See all carries the query to Search, whose chips, sort and scroll stand again after a hit is opened and left", async () => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1280, 800),
  );

  const asked: unknown[] = [];
  const selected: string[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_MESSAGE_SEARCH) {
        asked.push(request.payload);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { hits: MESSAGE_HITS } });
      }

      if (request.kind === ACT_KIND.TASKS_SELECT) {
        selected.push(request.payload.taskId);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({}, { tasks: LISTED });
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}`);

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  typeInPalette("flaky from:agents");
  await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);
  pressNamed("See all results");
  await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);
  await settleWindow();
  const carried = searchShown();
  pressNamed("Newest");
  await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);
  vi.useRealTimers();
  await settleWindow();

  const scroller = document.querySelector(".ui-collection-page-scroll");

  if (scroller === null) throw new Error("the Search view scrolls");
  act(() => {
    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event("scroll"));
  });

  const sorted = searchShown();

  const hitWords = [
    ...document.querySelectorAll(".ui-list-row-title > *, .ui-list-row-description > *"),
  ];

  const shownWords = hitWords.filter(
    (words) => !words.matches(`:has(.${REPLAY_PRIVATE}), .${REPLAY_PRIVATE}, .${REPLAY_PRIVATE} *`),
  );

  expect(hitWords.length).toBeGreaterThan(0);
  expect(shownWords).toEqual([]);

  const taskHit = [...document.querySelectorAll(".ui-list-row")].find((row) =>
    row.textContent?.startsWith("Description"),
  );

  act(() => {
    taskHit?.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settleWindow();
  const left = appWindowAt();
  await stepAppWindowBack();
  const back = searchShown();
  const newest = asked.at(-1);
  pressNamed("Best match");

  expect({ carried, sorted, left, selected, back, asked: newest, resorted: searchShown() }).toEqual(
    {
      carried: {
        at: `/${ACME.slug}/search`,
        typed: "flaky from:agents",
        lit: ["From: Any agent"],
        sort: "Best match",
        top: 0,
        heads: [
          "Release Manager",
          "Release Manager",
          `Description · ACME-17 ${TASKS[1].name}`,
          "Release Manager · Ops Manager",
        ],
        around: ["the deploy went red twice overnight", "merging once the last check lands"],
      },
      sorted: expect.objectContaining({ sort: "Newest", top: 120 }),
      left: expect.not.stringMatching(/\/search$/u),
      selected: [TASKS[1].id],
      back: { ...sorted },
      asked: {
        query: "flaky",
        filters: JSON.stringify({ from: [{ kind: "agents" }] }),
        sort: "newest",
        workspaceId: ACME.id,
      },
      resorted: expect.objectContaining({ sort: "Best match", top: 0 }),
    },
  );
});

function typeInSearch(text: string): void {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Search messages"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  if (field === null || setter === undefined) throw new Error("the Search page's field is drawn");
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function drawPhoneSearch(): Promise<Awaited<ReturnType<typeof drawAppWindow>>> {
  fakeActs({
    act: (request) =>
      Promise.resolve(
        request.kind === ACT_KIND.AGENTS_MESSAGE_SEARCH
          ? {
              status: FAKE_ANSWER.DONE,
              value: { hits: request.payload.query === "flaky" ? MESSAGE_HITS : [] },
            }
          : { status: FAKE_ANSWER.REFUSED, reason: "Not here." },
      ),
  });

  handState({}, { tasks: LISTED, settings: appSettingsWire(settingsView({})) });
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}`);

  return visit;
}

async function searched(type: (text: string) => void, text: string): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  type(text);
  await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);
  vi.useRealTimers();
  await settleWindow();
}

test("a phone's Search opens focused under Back and draws its filters only over results or a set filter", async () => {
  await drawPhoneSearch();

  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  await settleWindow();

  expect(document.activeElement?.getAttribute("placeholder")).toBe("Search Vespin");
  expect(filterLabels()).toEqual([]);

  await searched(typeInPalette, "zzqxv");
  expect(filterLabels()).toEqual([]);

  await searched(typeInPalette, "flaky");
  expect(filterLabels()).toContain("Messages");

  chooseFilter("Tasks");
  await searched(typeInPalette, "zzqxv");
  expect(filterLabels()).toContain("All");

  await searched(typeInPalette, "");
  expect(filterLabels()).toEqual([]);

  await searched(typeInPalette, "flaky");
  expect(document.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe("All");

  const opened = () => document.querySelector('[role="dialog"][data-open]');
  expect(opened()).not.toBeNull();
  act(() => opened()?.querySelector("button")?.click());
  await settleWindow();
  expect(opened()).toBeNull();
});

test("a phone's message search opens focused under Back and draws its filters only over results or a set filter", async () => {
  const visit = await drawPhoneSearch();
  await visit(`/${ACME.slug}/search`);
  await settleWindow();

  const sorts = () => document.querySelectorAll('[aria-label="Sort"] [role="radio"]').length;

  expect(document.activeElement?.getAttribute("aria-label")).toBe("Search messages");
  expect(sorts()).toBe(0);

  await searched(typeInSearch, "zzqxv");
  expect(sorts()).toBe(0);

  await searched(typeInSearch, "flaky");
  expect(sorts()).toBe(2);

  await searched(typeInSearch, "zzqxv from:agents");
  expect(sorts()).toBe(2);

  const back = document.querySelector<HTMLElement>('section[aria-label="Search"] button');
  act(() => back?.click());
  await settleWindow();
  expect(appWindowAt()).not.toBe(`/${ACME.slug}/search`);
});
