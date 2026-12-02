// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import {
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  TASK_SECTION_WRITE,
  type TaskSections,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import { applySectionWrite } from "@repo/features/task-section-writes";
import { workspaceSections } from "@repo/features/task-sections-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { type PinMove, TASK_MARK, type TaskMark } from "@repo/features/tasks-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, onTestFinished, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState, writeListedTasks } from "../testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { drawnSidebar, sidebarProps } from "../testing/desktop-sidebar.js";
import { type TasksControlOverrides, tasksControl } from "../testing/tasks-control.js";
import { keepViewChoices } from "../testing/view-choices.js";
import { ToastHost } from "../toast.js";

/**
 * sidebar-sections.test.ts -- the account's own sections in the sidebar:
 * each drawn over the agents kept in it, reached from an agent's menu, whose
 * Move to section writes the move and whose New section asks a name in a
 * card; a section named in place from the Managers head, renamed, moved,
 * and deleted at once with Undo; and the icon picker, every Lucide glyph in
 * a color and every emoji, found by one search. Synthetic throughout.
 */

const WORKSPACE: Workspace = {
  id: "workspace-personal",
  name: "Ada Lovelace",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const LAUNCH = "0a1b2c3d-0000-4000-8000-000000000001";

const roots: Root[] = [];

/**
 * Hears each pin and section write on the act port, as the window sends
 * them: a section write's writes, a task's pin as its mark, and a pin given
 * a place as its move, each landing.
 */
function hearWrites(
  asked: Partial<Asked>,
  answered: Promise<boolean> = Promise.resolve(true),
): void {
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_WRITE_SECTION]: ({ writes }) => {
      asked.writes?.push(...writes);

      return answered;
    },
    [ACT_KIND.TASKS_PIN]: ({ taskId, pinned, position }) => {
      if (position === undefined)
        asked.marks?.push([taskId, pinned ? TASK_MARK.PIN : TASK_MARK.UNPIN]);
      else asked.moves?.push({ agent: false, id: taskId, position });

      return Promise.resolve(true);
    },
    [ACT_KIND.AGENTS_PIN]: ({ agentId, position }) => {
      if (position !== undefined) asked.moves?.push({ agent: true, id: agentId, position });

      return Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
    },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  handState({});
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function task(id: string, name: string): TaskSummary {
  return {
    id,
    workspaceId: WORKSPACE.id,
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: "acme/relay",
  };
}

const INVITES = task("0a1b2c3d-0000-4000-8000-100000000001", "Invite expiry");
const RETRIES = task("0a1b2c3d-0000-4000-8000-100000000002", "Retry audit");

/** Launch, with its rocket, holding Invite expiry. */
const SECTIONS: TaskSections = {
  sections: [
    {
      id: LAUNCH,
      workspaceId: WORKSPACE.id,
      title: "Launch",
      icon: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" },
      createdAt: 1,
    },
  ],
  entries: [{ taskId: INVITES.id, sectionId: LAUNCH, addedAt: 2 }],
  agentEntries: [],
};

const SOMEDAY = "0a1b2c3d-0000-4000-8000-000000000002";

/** Launch, and Someday, made without an icon, holding Retry audit. */
const ICONLESS: TaskSections = {
  sections: [
    ...SECTIONS.sections,
    { id: SOMEDAY, workspaceId: WORKSPACE.id, title: "Someday", createdAt: 2 },
  ],
  entries: [...SECTIONS.entries, { taskId: RETRIES.id, sectionId: SOMEDAY, addedAt: 3 }],
  agentEntries: [],
};

/** Lets the window's document land, as main hands it, and what it moves settle. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

const STARS = "0a1b2c3d-0000-4000-8000-000000000003";
const LOST = "0a1b2c3d-0000-4000-8000-000000000004";

/** Launch, Stars in a teal telescope, a glyph only Lucide whole draws, and Lost, in a glyph no Lucide knows. */
const GLYPHS: TaskSections = {
  sections: [
    ...SECTIONS.sections,
    {
      id: STARS,
      workspaceId: WORKSPACE.id,
      title: "Stars",
      icon: {
        kind: TASK_SECTION_ICON_KIND.GLYPH,
        glyph: "telescope",
        color: TASK_SECTION_ICON_COLOR.TEAL,
      },
      createdAt: 2,
    },
    {
      id: LOST,
      workspaceId: WORKSPACE.id,
      title: "Lost",
      icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "no-such-glyph" },
      createdAt: 3,
    },
  ],
  entries: SECTIONS.entries,
  agentEntries: [],
};

/** Lets what the sidebar and the picker load on demand land: Lucide whole, and the emoji. */
async function settleLoaded(): Promise<void> {
  await act(async () => {
    await Promise.all([import("lucide-react"), import("@repo/features/emoji-data")]);
  });
  // The picker reads them through the test's Query client, which hands each answer on a tick of its own.
  await vi.waitFor(() =>
    assert.equal(testQueryClientNow().isFetching({ queryKey: ["icon-picker-glyphs"] }), 0),
  );
  await settleQueries(settle);
}

/** Types `words` into a field, as a person would. */
function typeInto(field: HTMLInputElement, words: string): void {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(field, words);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The dialog's field labeled `label`, failing where none is drawn. */
function dialogField(label: string): HTMLInputElement {
  const named = [...document.querySelectorAll<HTMLLabelElement>("label")].find(
    (candidate) => candidate.textContent === label,
  );

  const found =
    (named === undefined ? null : document.getElementById(named.htmlFor)) ??
    document.querySelector(`input[aria-label="${label}"]`);

  return found instanceof HTMLInputElement ? found : assert.fail(`no ${label} field`);
}

/** A Manager the live list carries, under Managers, whose Move to opens New section's card. */
const RELEASE_MANAGER: ListedAgent = {
  id: "0a1b2c3d-0000-4000-8000-00000000000c",
  taskId: null,
  workspaceId: WORKSPACE.id,
  repository: "acme/relay",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release Manager",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  settledAt: 2,
};

/** The sidebar listing both tasks and Release Manager over `sections`, each write it asks heard by `writes`, and anything else `rest` says of the tasks. */
function sidebarOver(
  sections: TaskSections,
  writes: TaskSectionWrite[],
  rest: TasksControlOverrides = {},
) {
  writeListedTasks({ taskSections: sections });
  hearWrites({ writes });

  const tasks = tasksControl({
    tasks: [INVITES, RETRIES],
    workspaces: [WORKSPACE],
    workspace: WORKSPACE,
    listedAgents: [RELEASE_MANAGER],
    ...rest,
  });

  return drawnSidebar(sidebarProps(tasks));
}

/** The sidebar over `sections`, Launch unless said, and a way to draw it again over other sections or tasks, as a refresh does. */
async function mountSidebarRedrawn(
  writes: TaskSectionWrite[],
  sections = SECTIONS,
  rest: TasksControlOverrides = {},
) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = async (sections: TaskSections, drawnRest = rest) => {
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            Fragment,
            null,
            sidebarOver(sections, writes, drawnRest),
            createElement(ToastHost),
          ),
        ),
      ),
    );
    await settle();
  };

  await draw(sections);

  return { container, draw };
}

/** The sidebar over `sections`, Launch unless said, each write it asks heard by `writes`. */
async function mountSidebar(
  writes: TaskSectionWrite[],
  sections = SECTIONS,
  rest: TasksControlOverrides = {},
): Promise<HTMLElement> {
  return (await mountSidebarRedrawn(writes, sections, rest)).container;
}

/** The header of the section titled `title`, failing where none is drawn. */
/** The first of a button's words a reader hears: a row's or a fold's name, before its count and its chord. */
function heardName(button: Element): string {
  const heard = [...button.children].find((part) => part.getAttribute("aria-hidden") !== "true");

  return heard?.textContent ?? "";
}

function sectionHeader(sidebar: HTMLElement, title: string): HTMLElement {
  const fold = [
    ...sidebar.querySelectorAll('nav[aria-label="Sections"] button[aria-expanded]'),
  ].find((each) => heardName(each) === title);

  const found = fold?.closest<HTMLElement>(".ui-group-header-head");

  return found ?? assert.fail(`no ${title} section`);
}

/** Opens the row named `name`'s menu, then the item listing the sections: Move to, a task's and a Manager's alike. */
function openMoveToSection(sidebar: HTMLElement, name: string): void {
  const rows = sidebar.querySelectorAll<HTMLElement>(
    '.sidebar-tasks > li > button, nav[aria-label="Managers"] .ui-list > li > button',
  );

  const row = [...rows].find((each) => each.textContent?.includes(name));

  assert.ok(row);
  act(() => {
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }));
  });
  act(() => item("Move to").click());
}

/** The dialog's button whose words are `label`, or else whose label is, failing where none is drawn; Lucide's Save glyph is no Save button. */
function dialogButton(label: string): HTMLButtonElement {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")];

  const found =
    buttons.find((button) => button.textContent === label) ??
    buttons.find((button) => button.getAttribute("aria-label") === label);

  return found ?? assert.fail(`no ${label} button`);
}

/** The menu item named `label`, failing where none is drawn. */
function item(label: string): HTMLElement {
  const name = [...document.querySelectorAll(".ui-menu-item-label")].find(
    (each) => each.textContent === label,
  );

  const found = name?.closest<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]');

  return found ?? assert.fail(`no ${label} in the menu`);
}

test("a section draws no Drag tasks here before the tasks are read", async () => {
  const sidebar = await mountSidebar([], SECTIONS, { tasks: [], listRead: false });
  const sections = sidebar.querySelector('nav[aria-label="Sections"]');

  assert.ok(sections);
  assert.equal(sections.textContent?.includes("Drag tasks here"), false);
});

/** Launch holding both tasks, Invite expiry on top, and Someday holding none. */
const BOTH_IN_LAUNCH: TaskSections = {
  sections: ICONLESS.sections,
  entries: [
    { taskId: INVITES.id, sectionId: LAUNCH, addedAt: 3 },
    { taskId: RETRIES.id, sectionId: LAUNCH, addedAt: 2 },
  ],
  agentEntries: [],
};

/** Opens the section titled `title`'s menu from its ⋯. */
function openSectionMenu(sidebar: HTMLElement, title: string): void {
  const actions = sidebar.querySelector<HTMLButtonElement>(`[aria-label="${title} actions"]`);
  assert.ok(actions);
  act(() => actions.click());
}

/** The words of every item the open menus draw, in order. */
function menuLabels(): string[] {
  return [...document.querySelectorAll(".ui-menu-item-label")].map(
    (each) => each.textContent ?? "",
  );
}

/** The sections' titles, in the order the sidebar draws them. */
function sectionTitles(sidebar: HTMLElement): string[] {
  const heads = sidebar.querySelectorAll('nav[aria-label="Sections"] .ui-group-header-head');

  return [...heads].map((head) => heardName(head.querySelector("button[aria-expanded]") ?? head));
}

/** `state` once the service has taken every write of `writes`, in order. */
function applied(state: TaskSections, writes: readonly TaskSectionWrite[]): TaskSections {
  return writes.reduce((was, write) => applySectionWrite(was, write, 30), state);
}

test("the last section deleted takes its group with it", async () => {
  const writes: TaskSectionWrite[] = [];
  const { container: sidebar, draw } = await mountSidebarRedrawn(writes);
  openSectionMenu(sidebar, "Launch");

  await act(async () => item("Delete section").click());
  await draw(applied(SECTIONS, writes.splice(0)));

  assert.equal(sidebar.querySelector('nav[aria-label="Sections"]'), null);
});

test("deleting the last section hands focus to the first, rather than letting it fall to the window", async () => {
  const writes: TaskSectionWrite[] = [];
  const { container: sidebar, draw } = await mountSidebarRedrawn(writes, BOTH_IN_LAUNCH);
  openSectionMenu(sidebar, "Launch");

  await act(async () => item("Delete section").click());
  await draw(applied(BOTH_IN_LAUNCH, writes.splice(0)));

  assert.deepEqual(sectionTitles(sidebar), ["Someday"]);
  assert.ok(sectionHeader(sidebar, "Someday").contains(document.activeElement));
});

test("a section offers Rename, Add icon where it wears none, its move, and Delete", async () => {
  const sidebar = await mountSidebar([], {
    sections: ICONLESS.sections,
    entries: ICONLESS.entries.filter((entry) => entry.sectionId !== SOMEDAY),
    agentEntries: [],
  });

  openSectionMenu(sidebar, "Someday");

  assert.deepEqual(menuLabels(), ["Rename", "Add icon", "Move down", "Delete section"]);
});

test("a section without an icon draws its title behind the fold's chevron alone, and one with an icon behind its icon", async () => {
  const sidebar = await mountSidebar([], ICONLESS);

  const toggle = sectionHeader(sidebar, "Someday").querySelector("button[aria-expanded]");
  assert.ok(toggle?.querySelector(".ui-group-header-icon") === null, "no glyph is drawn");
  assert.ok(toggle?.querySelector(".ui-group-header-chevron"), "the chevron stands at rest");
  const launch = sectionHeader(sidebar, "Launch").querySelector(".ui-group-header-icon");
  assert.equal(launch?.textContent, "🚀");
});

test("Move to section names a section without an icon with no glyph beside it", async () => {
  const sidebar = await mountSidebar([], ICONLESS);

  openMoveToSection(sidebar, "Release Manager");

  assert.equal(item("Launch").querySelector(".ui-menu-item-glyph")?.textContent, "🚀");
});

/** The Managers head's New section, which names a section in place. */
function newSectionButton(sidebar: HTMLElement): HTMLButtonElement {
  return (
    sidebar.querySelector<HTMLButtonElement>(
      'nav[aria-label="Managers"] button[aria-label="New section"]',
    ) ?? assert.fail("no New section on the Managers head")
  );
}

/** Presses the Managers head's New section, which names a section in place. */
function newSectionInPlace(sidebar: HTMLElement): HTMLInputElement {
  act(() => newSectionButton(sidebar).click());

  return sectionNameField();
}

/** The name field of the section being named in place, failing where none stands. */
function sectionNameField(): HTMLInputElement {
  return (
    document.querySelector<HTMLInputElement>(
      'nav[aria-label="Sections"] input[aria-label="Section name"]',
    ) ?? assert.fail("no section is named in place")
  );
}

/** Presses `key` in `field`. */
async function press(field: HTMLElement, key: string, shiftKey = false): Promise<void> {
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
  });
}

/**
 * The glyph color named `label` once it holds the focus. Note that it is
 * waited for, because the colors' popover hands its first focus over on
 * the next animation frame rather than as it opens.
 */
async function colorTakesFocus(label: string): Promise<HTMLElement> {
  await vi.waitFor(() => assert.equal(document.activeElement?.getAttribute("aria-label"), label));
  const focused = document.activeElement;
  assert.ok(focused instanceof HTMLElement);

  return focused;
}

/** Opens the menu of the section titled `title`, then chooses `label` on it. */
function sectionMenuChoose(sidebar: HTMLElement, title: string, label: string): void {
  const actions =
    sidebar.querySelector<HTMLButtonElement>(`[aria-label="${title} actions"]`) ??
    assert.fail(`no ${title} actions`);

  act(() => actions.click());
  act(() => item(label).click());
}

/** Opens New section from Release Manager's Move to section, then its icon well's picker. */
async function dialogPicker(sidebar: HTMLElement): Promise<void> {
  openMoveToSection(sidebar, "Release Manager");
  act(() => item("New section").click());
  act(() => dialogButton("Add icon").click());
  await settleLoaded();
}

test("Move to section's New section asks in a card that says the agent moves into it, and makes the section with no icon unless one is chosen", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  openMoveToSection(sidebar, "Release Manager");
  await act(async () => item("New section").click());
  const card = document.querySelector('[role="dialog"]') ?? assert.fail("no card");
  assert.ok(card.textContent?.includes("“Release Manager” moves into it"));
  assert.ok(dialogButton("Add icon"), "the icon well says no icon is chosen");
  typeInto(dialogField("Name"), "Someday");
  await act(async () => dialogButton("Create section").click());

  const made = writes[0];
  assert.equal(made?.kind, TASK_SECTION_WRITE.CREATE);
  assert.equal(made.title, "Someday");
  assert.equal("icon" in made, false);
});

test("New section waits on a name, and Enter in it makes the section", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  openMoveToSection(sidebar, "Release Manager");
  await act(async () => item("New section").click());
  assert.equal(dialogButton("Create section").disabled, true, "a blank name is not offered");
  const name = dialogField("Name");
  assert.ok(name.closest('[role="dialog"]'), "a form is a dialog, not an alert");
  typeInto(name, "S");
  assert.equal(dialogButton("Create section").disabled, false);
  await press(name, "Enter");

  assert.equal(writes[0]?.kind, TASK_SECTION_WRITE.CREATE);
  assert.equal(writes[0]?.kind === TASK_SECTION_WRITE.CREATE && writes[0].title, "S");
});

test("New section's field is labeled, and Enter on a blank name marks it invalid with the reason on it", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  openMoveToSection(sidebar, "Release Manager");
  await act(async () => item("New section").click());
  const name = dialogField("Name");
  assert.equal(name.getAttribute("aria-label"), null, "the visible label names the field");
  assert.notEqual(name.placeholder, "Name", "the placeholder is not the label again");
  assert.equal(name.getAttribute("aria-invalid"), null);

  await press(name, "Enter");
  const error = document.querySelector('[role="dialog"] [data-slot="field-error"]');
  assert.equal(name.getAttribute("aria-invalid"), "true");
  assert.equal(error?.textContent, "Name the section.");
  assert.ok(
    name
      .getAttribute("aria-describedby")
      ?.split(" ")
      .includes(error?.id ?? "missing"),
  );
  assert.deepEqual(writes, [], "no section is made from a blank name");
});

test("New section on the Managers head names a section in place, with no dialog, and Return makes it", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  const name = newSectionInPlace(sidebar);
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(document.activeElement, name);
  typeInto(name, "Someday");
  await press(name, "Enter");

  assert.equal(writes.length, 1);
  const made = writes[0];
  assert.equal(made?.kind, TASK_SECTION_WRITE.CREATE);
  assert.equal(made.title, "Someday");
  assert.equal(made.workspaceId, WORKSPACE.id);
  assert.equal("icon" in made, false);
  assert.equal(document.querySelector('input[aria-label="Section name"]'), null);
});

test("Escape on a section named in place makes nothing and hands the focus back to New section", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  const name = newSectionInPlace(sidebar);
  typeInto(name, "Someday");
  await press(name, "Escape");

  assert.deepEqual(writes, []);
  assert.equal(document.querySelector('input[aria-label="Section name"]'), null);
  assert.equal(document.activeElement, newSectionButton(sidebar));
});

test("Rename names a section in place, and Return keeps the new name with the icon it wears", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  sectionMenuChoose(sidebar, "Launch", "Rename");
  const name = sectionNameField();
  assert.equal(name.value, "Launch");
  typeInto(name, "Launch week");
  await press(name, "Enter");

  assert.deepEqual(writes, [
    {
      kind: TASK_SECTION_WRITE.EDIT,
      id: LAUNCH,
      title: "Launch week",
      icon: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" },
    },
  ]);
});

test("Remove icon in the picker clears a section's icon", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  sectionMenuChoose(sidebar, "Launch", "Rename");
  await act(async () => dialogButton("Change icon").click());
  await settleLoaded();
  assert.equal(
    document.querySelector('button[aria-label="rocket"]')?.getAttribute("aria-pressed"),
    "true",
  );
  await act(async () => dialogButton("Remove icon").click());
  await settleLoaded();
  await press(sectionNameField(), "Enter");

  assert.deepEqual(writes, [
    { kind: TASK_SECTION_WRITE.EDIT, id: LAUNCH, title: "Launch", icon: null },
  ]);
});

/** Each row's height as laid out here, in CSS pixels. */
const ROW_HEIGHT = 30;

/** What a drag in the sidebar asked: each pin or unpin, each pin's new place, and each write to the sections. */
interface Asked {
  marks: [string, TaskMark][];
  moves: PinMove[];
  writes: TaskSectionWrite[];
}

/** The Managers section's list, whose rows are dragged as a run's are. */
const MANAGERS_LIST = 'nav[aria-label="Managers"] .ui-list';

/**
 * Lays the sidebar out down one column, as jsdom does not: each row, and
 * each empty section's word, a row's height below the one before, and
 * everything holding some of them over exactly those, so each drop zone
 * stands over its own rows and no other's.
 */
function layOutRows(): void {
  const slots = () => [
    ...document.querySelectorAll(
      `.sidebar-tasks > li, ${MANAGERS_LIST} > li, .sidebar-section-slot, .ui-drop-slot`,
    ),
  ];

  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const all = slots();
    const own = all.indexOf(this);
    const held = own >= 0 ? [own] : all.flatMap((slot, at) => (this.contains(slot) ? [at] : []));
    const first = held[0];
    const last = held.at(-1);

    if (first === undefined || last === undefined) return DOMRect.fromRect();

    return DOMRect.fromRect({
      y: first * ROW_HEIGHT,
      width: 200,
      height: (last - first + 1) * ROW_HEIGHT,
    });
  });

  // jsdom captures no pointer; a drag asks its list to, as the window's would.
  for (const list of document.querySelectorAll(`.sidebar-tasks, ${MANAGERS_LIST}`)) {
    Object.assign(list, { setPointerCapture: () => undefined });
  }
}

/** The sidebar listing `plans` over `sections`, laid out down one column, what a drag asks heard by `asked`. */
async function mountDraggable(
  summaries: readonly TaskSummary[],
  sections: TaskSections,
  asked: Asked,
  rest: TasksControlOverrides = {},
): Promise<HTMLElement> {
  writeListedTasks({ taskSections: sections });
  hearWrites(asked);

  const tasks = tasksControl({
    tasks: [...summaries],
    workspaces: [WORKSPACE],
    workspace: WORKSPACE,
    ...rest,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(drawnSidebar(sidebarProps(tasks)))));
  await settle();
  layOutRows();

  return container;
}

test("Change icon opens a section's head with its picker open, where the glyph it wears, pressed, asks its color again from the one it wears", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes, GLYPHS);

  sectionMenuChoose(sidebar, "Stars", "Change icon");
  await settleLoaded();
  const telescope = dialogButton("Telescope");
  assert.equal(telescope.getAttribute("aria-pressed"), "true");
  await act(async () => telescope.click());
  assert.equal(dialogButton("Teal").getAttribute("aria-pressed"), "true");
  await act(async () => dialogButton("Black").click());
  await press(sectionNameField(), "Enter");

  assert.deepEqual(writes, [
    {
      kind: TASK_SECTION_WRITE.EDIT,
      id: STARS,
      title: "Stars",
      icon: { kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "telescope" },
    },
  ]);
});

test("a section wearing a glyph no Lucide knows still leaves the grid one tab stop", async () => {
  const sidebar = await mountSidebar([], GLYPHS);

  sectionMenuChoose(sidebar, "Lost", "Rename");
  await act(async () => dialogButton("Change icon").click());
  await settleLoaded();

  const panel = document.querySelector('[role="tabpanel"]') ?? assert.fail("no picker panel");
  assert.equal(panel.querySelectorAll('button:not([tabindex="-1"])').length, 1);
});

test("Enter in the search chooses the first thing it found, an emoji where no glyph matches", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  await dialogPicker(sidebar);
  const search = dialogField("Search icons and emoji");
  typeInto(search, "pickup truck");
  await settleLoaded();
  await press(search, "Enter");
  typeInto(dialogField("Name"), "Errands");
  await act(async () => dialogButton("Create section").click());

  const made = writes[0];
  assert.equal(made?.kind, TASK_SECTION_WRITE.CREATE);
  assert.deepEqual(made.icon, { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🛻" });
});

test("Icons and Emoji are tabs over the picker's panel, which the tab shown names, and Remove icon stands only while there is an icon", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);

  const kinds =
    document.querySelector<HTMLElement>('[role="tablist"][aria-label="Icon kind"]') ??
    assert.fail("the icon kinds are tabs");

  const tab = (label: string) =>
    [...kinds.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (each) => each.textContent === label,
    ) ?? assert.fail(`no ${label} tab`);

  const shown = (label: string) => {
    const panel =
      document.getElementById(tab(label).getAttribute("aria-controls") ?? "") ??
      assert.fail(`${label} controls no panel`);

    assert.equal(panel.getAttribute("role"), "tabpanel");
    assert.equal(panel.getAttribute("aria-labelledby"), tab(label).id);

    return panel;
  };

  assert.equal(tab("Icons").getAttribute("aria-selected"), "true");
  assert.ok(shown("Icons").querySelector('button[aria-label="Folder"]'));
  assert.equal(
    [...document.querySelectorAll("button")].some((each) => each.textContent === "Remove icon"),
    false,
  );

  await act(async () => tab("Emoji").click());
  await settleLoaded();

  assert.equal(tab("Emoji").getAttribute("aria-selected"), "true");
  assert.ok(shown("Emoji").querySelector('button[aria-label="grinning face"]'));
});

test("Shift-Enter in the search presses the first glyph it found, as Enter does, the keyboard taken to its colors, walked by the arrows, and Escape there goes back to the glyph", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  await dialogPicker(sidebar);
  const search = dialogField("Search icons and emoji");
  typeInto(search, "telescope");
  await settleLoaded();
  await press(search, "Enter", true);
  const noColor = await colorTakesFocus("Black");
  await press(noColor, "ArrowRight");
  const red = document.activeElement;
  assert.equal(red?.getAttribute("aria-label"), "Red");
  assert.ok(red instanceof HTMLElement);
  await press(red, "Escape");
  assert.equal(document.querySelector(".ui-icon-picker-flyout"), null);
  assert.ok(dialogField("Search icons and emoji"), "Escape leaves the picker standing");
  await act(async () => dialogButton("Telescope").click());
  const focused = await colorTakesFocus("Black");
  await act(async () => focused.click());
  typeInto(dialogField("Name"), "Stars");
  await act(async () => dialogButton("Create section").click());

  assert.deepEqual(writes[0]?.kind === TASK_SECTION_WRITE.CREATE ? writes[0].icon : undefined, {
    kind: TASK_SECTION_ICON_KIND.GLYPH,
    glyph: "telescope",
  });
});

test("Clear search empties the search, every glyph is offered again, and the caret stays in the search", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  const search = dialogField("Search icons and emoji");
  typeInto(search, "telescope");
  await settleLoaded();
  assert.equal(document.querySelector('button[aria-label="Folder"]'), null);
  await act(async () => dialogButton("Clear search").click());

  assert.equal(search.value, "");
  assert.ok(dialogButton("Folder"));
  assert.equal(document.activeElement, search);
});

test("ArrowDown in the search hands the focus to the grid's tab stop", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  const search = dialogField("Search icons and emoji");
  typeInto(search, "telescope");
  await settleLoaded();
  await press(search, "ArrowDown");

  assert.equal(document.activeElement?.getAttribute("aria-label"), "Telescope");
});

test("the arrows move the grid's one tab stop with the focus", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  const folder = dialogButton("Folder");
  await act(async () => folder.focus());
  await act(async () => {
    folder.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });

  assert.equal(document.activeElement?.getAttribute("aria-label"), "Star");
  assert.equal(dialogButton("Star").getAttribute("tabindex"), "0");
  assert.equal(folder.getAttribute("tabindex"), "-1");
});

test("with a glyph's colors open, the arrows step the glyphs past them, and another glyph pressed takes the keyboard to its own colors", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  await act(async () => dialogButton("Folder").click());
  const layers = dialogButton("Layers");
  await act(async () => layers.focus());
  await press(layers, "ArrowRight");
  assert.equal(document.activeElement?.getAttribute("aria-label"), "Heart");

  await act(async () => dialogButton("Star").click());
  await colorTakesFocus("Black");
  assert.equal(document.querySelectorAll(".ui-icon-picker-flyout").length, 1);
});

test("a glyph's colors take the focus as they open, not a frame later, so a key pressed at once lands on a color", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  // No frame runs, so nothing that waits a frame to move the focus can.
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
  await act(async () => dialogButton("Folder").click());

  assert.equal(document.activeElement?.getAttribute("aria-label"), "Black");
});

test("Escape closes a glyph's colors even once the focus has gone back to the glyph", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  const folder = dialogButton("Folder");
  await act(async () => folder.click());
  await colorTakesFocus("Black");
  await act(async () => folder.focus());
  await press(folder, "Escape");

  assert.equal(document.querySelector(".ui-icon-picker-flyout"), null);
  assert.ok(dialogField("Search icons and emoji"), "Escape leaves the picker standing");
});

test("a glyph pressed again while its colors stand open closes them, its press taking the focus first as a pointer's does", async () => {
  const sidebar = await mountSidebar([]);

  await dialogPicker(sidebar);
  const folder = dialogButton("Folder");
  await act(async () => folder.click());
  assert.ok(document.querySelector(".ui-icon-picker-flyout"), "the colors are asked");
  await act(async () => folder.focus());
  await act(async () => folder.click());

  assert.equal(document.querySelector(".ui-icon-picker-flyout"), null);
});

test("an emoji typed into the search is offered first, one the grid leaves out included", async () => {
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  await dialogPicker(sidebar);
  const search = dialogField("Search icons and emoji");
  typeInto(search, "🫩");
  await settleLoaded();
  await press(search, "Enter");
  typeInto(dialogField("Name"), "Tired");
  await act(async () => dialogButton("Create section").click());

  const made = writes[0];
  assert.equal(made?.kind, TASK_SECTION_WRITE.CREATE);
  assert.deepEqual(made.icon, { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🫩" });
});

test("a glyph the account chose last is offered first under Recent in the color it was chosen in, which its colors start on", async () => {
  keepViewChoices([
    {
      id: "0a1b2c3d-0000-4000-8000-0000000000e1",
      key: VIEW_CHOICE_KEY.RECENT_SECTION_ICONS,
      workspaceId: null,
      value: [
        {
          kind: TASK_SECTION_ICON_KIND.GLYPH,
          glyph: "telescope",
          color: TASK_SECTION_ICON_COLOR.RED,
        },
      ],
    },
  ]);
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes);

  await dialogPicker(sidebar);
  const recent = document.querySelector('section[aria-label="Recent"]') ?? assert.fail("no Recent");
  const first = recent.querySelector("button") ?? assert.fail("nothing under Recent");
  assert.equal(first.getAttribute("aria-label"), "Telescope");
  assert.equal(first.querySelector("svg")?.getAttribute("data-icon-color"), "red");
  await act(async () => first.click());
  assert.equal(dialogButton("Red").getAttribute("aria-pressed"), "true");
  await act(async () => dialogButton("Teal").click());
  typeInto(dialogField("Name"), "Stars");
  await act(async () => dialogButton("Create section").click());

  const made = writes[0];
  assert.equal(made?.kind, TASK_SECTION_WRITE.CREATE);
  assert.deepEqual(made.icon, {
    kind: TASK_SECTION_ICON_KIND.GLYPH,
    glyph: "telescope",
    color: TASK_SECTION_ICON_COLOR.TEAL,
  });
});

/** A moment after every stamp the fixtures carry, at which a drag's writes are taken. */
const AFTER_FIXTURES = 10;

/** Nothing asked yet. */
const noneAsked = (): Asked => ({ marks: [], moves: [], writes: [] });

/** The words of the menu standing open. */
function menuWords(): string[] {
  return [...document.querySelectorAll(".ui-menu-item-label")].map(
    (each) => each.textContent ?? "",
  );
}

/** Answers the window's media queries as a phone does, its pointer a finger. */
function underAFinger(): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

test("under a finger, a section's menu moves it up among the sections", async () => {
  underAFinger();
  const writes: TaskSectionWrite[] = [];
  const sidebar = await mountSidebar(writes, ICONLESS);
  const drawn = workspaceSections(ICONLESS, WORKSPACE.id).map((section) => section.title);
  const last = drawn.at(-1) ?? assert.fail("two sections stand");
  const actions = sidebar.querySelector<HTMLButtonElement>(`[aria-label="${last} actions"]`);
  assert.ok(actions);

  await act(async () => actions.click());
  assert.ok(!menuWords().includes("Move down"), "the last section has no Move down");
  await act(async () => item("Move up").click());

  const after = writes.reduce(
    (state, write) => applySectionWrite(state, write, AFTER_FIXTURES),
    ICONLESS,
  );

  assert.deepEqual(
    workspaceSections(after, WORKSPACE.id).map((section) => section.title),
    [...drawn].reverse(),
  );
});

test("a section moved twice before the first move is handed back stands where the second move put it", async () => {
  const asked = noneAsked();

  const section = (id: string, title: string, position: string, createdAt: number) => ({
    id,
    workspaceId: WORKSPACE.id,
    title,
    position,
    createdAt,
  });

  const placed: TaskSections = {
    sections: [
      section(LAUNCH, "Launch", "a0", 1),
      section(SOMEDAY, "Someday", "a1", 2),
      section(STARS, "Stars", "a2", 3),
    ],
    entries: [],
    agentEntries: [],
  };

  const sidebar = await mountDraggable([], placed, asked);
  // Note that the section writes are heard but answered only at the end, as main has not yet handed its state back.
  const { promise: answered, resolve: answer } = Promise.withResolvers<boolean>();
  hearWrites(asked, answered);
  onTestFinished(() => answer(true));

  // Note that the writes are heard but never handed back, as main's state has not yet reached the window.
  const moveDown = async (title: string) => {
    const fold = sectionHeader(sidebar, title).querySelector<HTMLElement>("button[aria-expanded]");
    await act(async () => fold?.focus());
    await act(async () => {
      runAppCommand(APP_COMMAND.MOVE_ROW_DOWN);
    });
  };

  await moveDown("Launch");
  // Note that the first move is drawn before the second is pressed, as a window draws it before the next key, since the test's client hands its writes to React on a timer of its own.
  await vi.waitFor(() => assert.deepEqual(sectionTitles(sidebar), ["Someday", "Launch", "Stars"]));
  await moveDown("Someday");

  const written = asked.writes.reduce(
    (state, write) => applySectionWrite(state, write, AFTER_FIXTURES),
    placed,
  );

  assert.deepEqual(
    workspaceSections(written, WORKSPACE.id).map(({ title }) => title),
    ["Launch", "Someday", "Stars"],
  );
});
