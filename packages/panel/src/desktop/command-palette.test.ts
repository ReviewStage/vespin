// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { AUTOMATION_FOLLOW } from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_TREE_ENTRY,
  type Task,
  type TaskPullRequestLine,
  type TaskSummary,
} from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead, AppInboxItems } from "@repo/host/app-state";
import { EXPERIMENT, HOST_CAPABILITY, type HostCapability } from "@repo/settings";
import { SETTINGS_VIEW, type SettingsView } from "@repo/settings/settings-views";
import { APP_COMMAND, type AppCommand } from "@repo/settings/shortcuts";
import { experimentsOn, settingsView } from "@repo/settings/testing";
import { agentTab, fileTab, pageTab, subagentTab } from "@repo/ui/tab-strip-model";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, createElement, Fragment, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  appCommandOffered,
  runAppCommand,
  useAppCommand,
  useMenuCommands,
} from "../app-commands.js";
import { useCopyLink } from "../links-at-hand.js";
import { installPanelSpanRecorder, PANEL_SPAN, type PanelSpan } from "../panel-spans.js";
import { PANEL_TAB, type PanelTab } from "../panel-tabs.js";
import { ROUTED_PLACE, type RoutedPlace } from "../places/routed-places.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { fileLook } from "../tasks/file-look.js";
import { SIDE_PANEL_TAB } from "../tasks/task-tab-model.js";
import type { SidePanelControl } from "../tasks/use-side-panel.js";
import { NO_LOOKS, useTaskLooks } from "../tasks/use-task-looks.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { fakeActPort, fakeActPortCalls, fakeAppBridge } from "../testing/app-bridge.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import {
  DESKTOP_CAPABILITIES,
  handCapabilities,
  handHostReads,
  handMembers,
  handState,
  holdAutomations,
  stateWith,
  withExperiments,
  writeExperiments,
} from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { drawnSidebar, sidebarProps } from "../testing/desktop-sidebar.js";
import { DOCUMENT_TASK } from "../testing/document-task.js";
import { keyPressed, reportEventTiming } from "../testing/event-timing.js";
import { restOn } from "../testing/hint-rest.js";
import { overEveryTask, type StandingTaskList, standingTaskList } from "../testing/history-rows.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { openTaskMenu } from "../testing/task-menu.js";
import {
  agentsControl,
  listedAgent,
  newTaskControl,
  taskAgentsOf,
  tasksControl,
} from "../testing/tasks-control.js";
import { newestToastSays } from "../testing/toast.js";
import {
  holdingInboxChoice,
  type TestWindowRouter,
  windowRouter,
} from "../testing/window-router.js";
import { ToastHost } from "../toast.js";
import { CommandPalette } from "./command-palette.js";
import { DesktopTasks } from "./desktop-tasks.js";
import { ListedAutomations } from "./listed-automations.js";

/** Where the palette sent the window: each tab and each Settings page it asked for, in order. */
interface Sent {
  tabs: PanelTab[];
  views: SettingsView[];
}

const roots: Root[] = [];

/** The task list's collections a case stands rows on, the window's own where it stands none. */
let listed: StandingTaskList | undefined;

/** The router of the window each palette opened by `openPalette` stands under, the latest last. */
const windows: TestWindowRouter[] = [];

beforeEach(installScrollIntoView);

afterEach(() => {
  listed = undefined;
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

/** The palette's props as the window hands them, beside an agent's page where one tells its workspace, and the routed place it stands on. */
type WindowPaletteProps = Omit<Parameters<typeof CommandPalette>[0], "links"> & {
  place?: RoutedPlace | undefined;
};

/** The palette offering the links at hand through the window's own Copy link, over task collections holding every task its tab holds, or what a case stood on them (`listed`). */
function LinkedPalette({ place, ...props }: WindowPaletteProps): React.JSX.Element {
  const links = useCopyLink(props.tasks, undefined, true, SHELL_ROOM.WIDE, undefined, place);

  const palette = createElement(CommandPalette, { ...props, links });

  // The window's task collections hold every task the tab holds, as its root feeds them beside the tab, or what a case stood on them.
  return listed === undefined ? overEveryTask(props.tasks, palette) : listed.provide(palette);
}

/** The palette as the window draws it, under a window's router standing at `at`, `/app` unless said, whose place its links read, an Inbox item there standing where `held` says. */
function WindowPalette({
  at = "/app",
  held,
  ...props
}: WindowPaletteProps & {
  at?: string | undefined;
  held?: InboxChoice | undefined;
}): React.JSX.Element {
  const [router] = useState(() => {
    const made = windowRouter(createMemoryHistory({ initialEntries: [at] }));
    windows.push(made);

    return made;
  });

  const holding = held === undefined ? null : holdingInboxChoice(held);

  return router.provide(
    createElement(Fragment, null, holding, createElement(LinkedPalette, props)),
  );
}

/** The palette over a window on its Tasks tab, opened by ⌘K's command, every page it opens recorded. */
function openPalette(
  tasks: TasksControl = tasksControl(),
  readFiles: (taskId: string) => Promise<TasksTreeAnswer> = () =>
    Promise.reject(new Error("no repository is open")),
  capabilities: readonly HostCapability[] = DESKTOP_CAPABILITIES,
  tab: PanelTab = PANEL_TAB.TASKS,
  /** The routed place the window stands on, which offers its own links. */
  place?: RoutedPlace,
  /** The address the window's router stands at, which a place the router alone stands, a person's page, is read from. */
  at = "/app",
  /** Where the Inbox item its address names stands, as the door that chose it held it. */
  held?: InboxChoice,
  /** The stage's room, a phone's drawing the palette as Search's page. */
  room: ShellRoom = SHELL_ROOM.WIDE,
): Sent {
  const sent: Sent = { tabs: [], views: [] };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  const palette = createElement(WindowPalette, {
    available: true,
    tab,
    onTabChange: (tab) => sent.tabs.push(tab),
    tasks,
    settings: {
      rows: {
        settings: settingsView(),
        accountDrawn: true,
        capabilities,
      },
      capabilities,
      onViewChange: (view) => sent.views.push(view),
    },
    place,
    at,
    held,
  });

  // The repository's files are read whole through the act port, by the plan they stand on.
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_TREE]: (payload) => readFiles("taskId" in payload ? payload.taskId : ""),
  });
  const roomed = createElement(ShellRoomContext.Provider, { value: room }, palette);
  act(() => root.render(withQueryClient(listed === undefined ? roomed : listed.provide(roomed))));
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });

  return sent;
}

/** The window's look at `looked`, as its shell takes one while the plan is on screen, and none while it is covered. */
function Looker({ looked }: { looked: typeof DOCUMENT_TASK | undefined }): null {
  useTaskLooks(looked, undefined);

  return null;
}

/** The palette over `DOCUMENT_TASK` drawn, looked at or covered as `looked` says, redrawn by the answer, over `tasks` where it is given. */
function paletteOverTask(): (
  looked: typeof DOCUMENT_TASK | undefined,
  over?: TasksControl,
) => void {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));

  const tasks = tasksControl({
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    activeTaskId: DOCUMENT_TASK.id,
  });

  return (looked, over = tasks) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            Fragment,
            null,
            createElement(Looker, { looked }),
            createElement(WindowPalette, {
              available: true,
              tab: PANEL_TAB.TASKS,
              onTabChange: () => undefined,
              tasks: over,
              settings: {
                rows: {
                  settings: settingsView(),
                  accountDrawn: true,
                  capabilities: DESKTOP_CAPABILITIES,
                },
                capabilities: DESKTOP_CAPABILITIES,
                onViewChange: () => undefined,
              },
            }),
          ),
        ),
      ),
    );
}

/** The rows ⌘K lists for "mark", the palette opened afresh. */
function markRows(): string[] {
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });
  type("mark");

  // Note that the Keyboard shortcuts page's own U row is found by the word too, and is no mark of the plan's.
  return rows().filter(
    (row) => /^Mark as (un)?read/u.test(row) && !row.endsWith("· Keyboard shortcuts"),
  );
}

test("⌘K marks the task on screen unread, and offers no mark for a task Settings or the Inbox covers", async () => {
  const draw = paletteOverTask();
  draw(undefined);
  assert.deepEqual(markRows(), []);
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K closes");
  });

  const marks: string[] = [];
  fakeActPort({
    [ACT_KIND.TASKS_MARK_READ]: ({ taskId, readMark }) => {
      marks.push(`${readMark}:${taskId}`);

      return Promise.resolve(true);
    },
  });
  draw(DOCUMENT_TASK);
  assert.deepEqual(markRows(), ["Mark as unread"]);
  press("Mark as unread");
  // Note that the plan on screen is looked at as it opens, so the mark by hand is the newest asked,
  // which reaches the act port a few steps after the press, as its mutation sends it.
  await vi.waitFor(() => assert.equal(marks.at(-1), `unread:${DOCUMENT_TASK.id}`));
});

/** Whether the palette stands where a reader meets it: its card drawn, and hidden by nothing around it. */
function paletteShown(): boolean {
  const card = document.querySelector('[role="dialog"][aria-label="Command palette"]');

  return card !== null && card.closest("[hidden]") === null;
}

function field(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input[role="combobox"]');
  assert.ok(input, "the search field is drawn");

  return input;
}

/** The options of the radio group named Filter. */
function filterOptions(): HTMLButtonElement[] {
  const group = document.querySelector('[role="radiogroup"][aria-label="Filter"]');
  assert.ok(group, "the filters are drawn");

  return [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

function chooseFilter(name: string): void {
  const option = filterOptions().find((each) => each.textContent === name);
  assert.ok(option, `the ${name} filter is drawn`);
  act(() => option.click());
}

function type(words: string): void {
  const input = field();
  // Note that the value goes in through the prototype's setter, because React
  // tracks the field's own and would read a change made there as none.
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(input, words);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The words a reader hears in a part of a row: its text but for a mark hidden from a screen reader, a workspace's tile's letter among them. */
function heard(node: Node): string {
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return "";

  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";

  return [...node.childNodes].map(heard).join("");
}

/** Each row the palette lists, as its name, the muted words after it, and a task's key at its end. */
function rows(): string[] {
  return [...document.querySelectorAll('[role="option"]')].map((row) =>
    [
      row.querySelector(".ui-combobox-option-label"),
      row.querySelector(".ui-combobox-option-detail"),
      row.querySelector("[data-task-key]"),
    ]
      .flatMap((part) => (part === null ? [] : [heard(part)]))
      .join(" · "),
  );
}

/** Presses the row listed as exactly these words. */
function press(listed: string): void {
  const at = rows().indexOf(listed);
  const row = document.querySelectorAll<HTMLElement>('[role="option"]')[at];
  assert.ok(row, `${listed} is listed`);
  act(() => row.click());
}

/** The Settings pages by their names, in the order the palette lists them with no experiment on: Account's own page is Account, and the Workspace page, whose head names the listed workspace, is Workspace here. */
const SETTINGS_PAGES = [
  "Account",
  "Preferences",
  "Workspace",
  "Cloud environment",
  "Agents",
  "Machines",
  "Integrations",
  "Vespin MCP & CLI",
  "Appearance",
  "This Mac",
  "About",
  "Keyboard shortcuts",
  "Experimental",
];

test("the Settings filter lists every Settings page by its name, ahead of the settings", () => {
  openPalette();
  chooseFilter("Settings");

  assert.deepEqual(rows().slice(0, SETTINGS_PAGES.length), SETTINGS_PAGES);
});

test("the Settings filter lists Memory after Cloud environment only while the listed workspace has the Memory experiment on", async () => {
  const acme = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };
  handState(experimentsOn(EXPERIMENT.MEMORY));
  await paletteUnderState(tasksControl({ workspaces: [acme], workspace: acme }));
  chooseFilter("Settings");

  assert.deepEqual(rows().slice(0, 5), [
    "Account",
    "Preferences",
    "Workspace",
    "Cloud environment",
    "Memory",
  ]);

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";

  handState({});
  await paletteUnderState(tasksControl({ workspaces: [acme], workspace: acme }));
  chooseFilter("Settings");
  assert.ok(!rows().includes("Memory"), "Memory off lists no Memory page");
});

test("on a platform without Mac commands, the Settings filter lists no This Mac page, and finds none of its rows", () => {
  const offered = DESKTOP_CAPABILITIES.filter((each) => each !== HOST_CAPABILITY.MACHINE_COMMANDS);
  const shown = SETTINGS_PAGES.filter((page) => page !== "This Mac");
  openPalette(undefined, undefined, offered);
  chooseFilter("Settings");

  assert.deepEqual(rows().slice(0, shown.length), shown);
  type("Let agents run commands on this Mac");
  assert.equal(
    rows().some((row) => row.includes("Let agents run commands")),
    false,
  );
});

test("a page is found by its name, above every setting the query finds", () => {
  openPalette();
  chooseFilter("Settings");

  type("settings");

  // Note that the Settings shortcut's own row scores higher on the word than
  // any page does, and the pages still come first.
  assert.deepEqual(rows().slice(0, SETTINGS_PAGES.length + 1), [
    ...SETTINGS_PAGES,
    "Settings · Keyboard shortcuts",
  ]);
  type("agents");
  assert.equal(rows()[0], "Agents");
});

test('"the" finds Theme, marking the words it begins, while "thm" finds no Theme, since only a file or a command is found by letters in order', () => {
  openPalette();

  type("the");

  const theme = [...document.querySelectorAll('[role="option"]')].find(
    (row) => row.querySelector(".ui-combobox-option-label")?.textContent === "Theme",
  );

  assert.ok(theme, '"the" finds Theme');
  assert.deepEqual(
    [...theme.querySelectorAll(".ui-combobox-option-label mark")].map((mark) => mark.textContent),
    ["The"],
  );
  type("thm");
  assert.equal(
    rows().some((row) => row.startsWith("Theme")),
    false,
  );
});

test("a key typed in ⌘K stands in its field at once, and the rows are ranked for it in a render of their own after", async () => {
  openPalette();
  chooseFilter("Settings");
  const before = rows();

  // Note that the key goes in outside `act`, which would draw the ranking's own render with it, so the paint the key gets is the one read.
  const input = field();
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  flushSync(() => {
    setValue?.call(input, "agents");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const painted = { typed: field().value, rows: rows() };
  await act(() => Promise.resolve());

  assert.deepEqual(painted, { typed: "agents", rows: before });
  assert.equal(rows()[0], "Agents");
});

test("a Return pressed before the rows are ranked for the words typed chooses the row they rank first, never one the earlier words ranked or highlighted", async () => {
  const sent = openPalette();
  chooseFilter("Settings");
  key({ key: "ArrowDown" });
  key({ key: "ArrowDown" });

  // Note that the key and the Return go in outside `act`, which would draw the ranking's own render between them.
  const input = field();
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  flushSync(() => {
    setValue?.call(input, "integrations");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  flushSync(() => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  });
  const before = { tabs: [...sent.tabs], views: [...sent.views] };
  await act(() => Promise.resolve());

  assert.deepEqual(before, { tabs: [], views: [] }, "nothing chosen from the earlier rows");
  // Note that choosing the page is what opens Settings on it (`settings-link.ts`).
  assert.deepEqual(sent, { tabs: [], views: [SETTINGS_VIEW.INTEGRATIONS] });
});

test("a Return held for its words is let go once other words are typed before they are ranked, choosing nothing", async () => {
  const sent = openPalette();
  chooseFilter("Settings");

  // Note that the keys and the Return go in outside `act`, which would draw the ranking's own render between them.
  const input = field();
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  const typeNow = (words: string) =>
    flushSync(() => {
      setValue?.call(input, words);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  typeNow("integrations");
  flushSync(() => {
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  });
  typeNow("agents");
  await act(() => Promise.resolve());

  assert.deepEqual(sent, { tabs: [], views: [] });
  assert.equal(rows()[0], "Agents", "the palette stands, ranked for the words now typed");
});

test("choosing a page opens Settings on that page", () => {
  const sent = openPalette();
  chooseFilter("Settings");

  press("Integrations");

  // Note that choosing the page is what opens Settings on it (`settings-link.ts`).
  assert.deepEqual(sent, { tabs: [], views: [SETTINGS_VIEW.INTEGRATIONS] });
  assert.equal(paletteShown(), false, "the palette closed");
});

/** The filter standing checked. */
function chosenFilter(): string | null | undefined {
  return filterOptions().find((each) => each.getAttribute("aria-checked") === "true")?.textContent;
}

/** Presses a key in the search field, answering whether the field kept it for itself. */
function key(init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    field().dispatchEvent(event);
  });

  return !event.defaultPrevented;
}

const LEFT = { key: "ArrowLeft", code: "ArrowLeft" } as const;
const RIGHT = { key: "ArrowRight", code: "ArrowRight" } as const;
const BACK = { key: "[", code: "BracketLeft", metaKey: true } as const;
const FORWARD = { key: "]", code: "BracketRight", metaKey: true } as const;

/** The footer's hints, each its keys and then its words: the hints along the foot, the last thing the palette draws. */
function footer(): (string | null)[] {
  return [...(document.querySelector("[cmdk-root]")?.lastElementChild?.children ?? [])].map(
    (hint) => hint.textContent,
  );
}

test("with the field empty, ← and → step through the filters, wrapping at the ends, and with no task open never land on This task", () => {
  openPalette();

  assert.equal(key(RIGHT), false, "the step is the palette's, not the caret's");
  assert.equal(chosenFilter(), "Tasks");
  key(RIGHT);
  assert.equal(chosenFilter(), "Agents", "with no task open, This task is stepped past");
  key(LEFT);
  key(LEFT);
  assert.equal(chosenFilter(), "All");
  key(LEFT);
  assert.equal(chosenFilter(), "Settings", "stepping back from All wraps to the last filter");
  key(RIGHT);
  assert.equal(chosenFilter(), "All", "stepping on from the last filter wraps to All");
});

test("a task closed while ⌘K stands on This task turns the palette back to All", () => {
  const drawn = paletteOverTask();
  drawn(undefined);
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });
  chooseFilter("This task");

  drawn(undefined, tasksControl());
  assert.equal(chosenFilter(), "All");
});

test("once anything is typed, ← and → only move the caret, even at the text's ends", () => {
  openPalette();
  type("invite");
  const input = field();

  for (const at of [0, 3, 6]) {
    input.setSelectionRange(at, at);
    assert.equal(key(LEFT), true, `← at ${at} is the caret's`);
    assert.equal(key(RIGHT), true, `→ at ${at} is the caret's`);
  }

  assert.equal(chosenFilter(), "All");
  assert.equal(input.value, "invite");
});

test("⌘[ and ⌘] step through the filters, wrapping at the ends, whether or not anything is typed", () => {
  openPalette();

  assert.equal(key(FORWARD), false, "the window's Forward is held off");
  assert.equal(chosenFilter(), "Tasks");
  type("invite");
  key(FORWARD);
  assert.equal(chosenFilter(), "Agents");
  assert.equal(key(BACK), false, "the window's Back is held off");
  key(BACK);
  key(BACK);
  assert.equal(chosenFilter(), "Settings", "stepping back from All wraps to the last filter");
  key(FORWARD);
  assert.equal(chosenFilter(), "All", "stepping on from the last filter wraps to All");
  assert.equal(field().value, "invite", "the words stay as typed");
});

test("a press on a filter chooses it and leaves the caret in the field, no filter taking the keyboard", () => {
  openPalette();
  type("invite");
  act(() => field().focus());
  assert.deepEqual(
    filterOptions().filter((each) => each.tabIndex >= 0),
    [],
    "no filter is a tab stop",
  );
  const inbox = filterOptions().find((each) => each.textContent === "Inbox");
  assert.ok(inbox);
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  act(() => {
    inbox.dispatchEvent(down);
  });
  assert.equal(down.defaultPrevented, true, "the press does not move the keyboard");
  act(() => inbox.click());
  assert.equal(chosenFilter(), "Inbox");
  assert.equal(document.activeElement, field(), "the caret stays in the field");
  assert.equal(field().value, "invite");
});

/** Where the row chosen stands in the list, the one Return opens. */
function chosenRowAt(): number {
  return [...document.querySelectorAll('[role="option"]')].findIndex(
    (row) => row.getAttribute("aria-selected") === "true",
  );
}

test("a filter chosen, and ⌘K run again, choose the first row wherever the arrows left the choice", () => {
  openPalette();
  chooseFilter("Settings");
  key({ key: "ArrowDown" });
  key({ key: "ArrowDown" });
  assert.equal(chosenRowAt(), 2);

  key(RIGHT);
  assert.equal(chosenFilter(), "All");
  assert.equal(chosenRowAt(), 0, "the filter's first row is chosen");

  key({ key: "ArrowDown" });
  assert.equal(chosenRowAt(), 1);
  act(() => {
    assert.ok(
      runAppCommand(APP_COMMAND.COMMAND_PALETTE),
      "the menu bar's ⌘K runs over the palette",
    );
  });
  assert.equal(chosenRowAt(), 0, "the first row is chosen again");
});

test("in a row too narrow for every filter, the filter a key chooses is scrolled into view along the row alone", async () => {
  openPalette();
  // Note that the field takes focus once the card is no longer hidden, a beat after the palette opens.
  await vi.waitFor(() => assert.ok(document.activeElement === field(), "the field takes focus"));
  const bar = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Filter"]');
  assert.ok(bar);
  // Note that the test lays the row out itself, a hundred pixels wide with each filter fifty, because jsdom lays nothing out.
  Object.defineProperty(bar, "clientWidth", { configurable: true, value: 100 });
  filterOptions().forEach((option, at) => {
    Object.defineProperty(option, "offsetLeft", { configurable: true, value: at * 50 });
    Object.defineProperty(option, "offsetWidth", { configurable: true, value: 50 });
  });
  key(FORWARD);
  assert.equal(bar.scrollLeft, 0, "Tasks already stands in view");
  key(FORWARD);
  assert.equal(chosenFilter(), "Agents");
  assert.equal(bar.scrollLeft, 50);
  key(BACK);
  key(BACK);
  key(BACK);
  assert.equal(chosenFilter(), "Settings");
  assert.equal(bar.scrollLeft, 350);
  key(FORWARD);
  assert.equal(chosenFilter(), "All");
  assert.equal(bar.scrollLeft, 0);
  assert.equal(document.activeElement, field(), "the caret stays in the field");
});

test("the footer names the keys that step the filters now: ← → while the field is empty, ⌘[ / ⌘] once typed", () => {
  openPalette();
  assert.deepEqual(footer(), ["↑↓ Select", "⏎ Open", "←→ Filter"]);

  type("invite");
  assert.deepEqual(footer(), ["↑↓ Select", "⏎ Open", "⌘[ / ⌘] Filter"]);

  type("");
  assert.deepEqual(footer(), ["↑↓ Select", "⏎ Open", "←→ Filter"]);
});

/** Offers the Inbox and Tasks, which open places, and Show my tasks, which no menu offers and so wears no glyph of its own. */
function OffersPlaces(): null {
  useAppCommand(APP_COMMAND.INBOX, () => undefined);
  useAppCommand(APP_COMMAND.TASKS, () => undefined);
  useAppCommand(APP_COMMAND.SHOW_MY_TASKS, () => undefined);

  return null;
}

/** The palette over a window offering `OffersPlaces`'s commands. */
function openPaletteOverPlaces(): void {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(OffersPlaces))));
  openPalette();
}

test("the footer says Return runs a command chosen and opens anything else", () => {
  openPaletteOverPlaces();

  type("go to inbox");
  assert.equal(rows()[0], "Go to inbox");
  assert.deepEqual(footer(), ["↑↓ Select", "⏎ Run", "⌘[ / ⌘] Filter"]);

  type("theme");
  assert.equal(rows()[0], "Theme · Appearance");
  assert.deepEqual(footer(), ["↑↓ Select", "⏎ Open", "⌘[ / ⌘] Filter"]);
});

test("⌘K says a place it opens as Go to the place, and the menus' own words stand for the rest", () => {
  openPaletteOverPlaces();
  chooseFilter("Commands");

  assert.ok(rows().includes("Go to inbox"));
  assert.ok(rows().includes("Go to tasks"));
  assert.ok(rows().includes("Show my tasks"));
  assert.ok(!rows().includes("Inbox"), "the place is never said bare, as a verb would be");
});

test("the field asks to search Vespin under All, and the kind under its filter", () => {
  openPalette();
  assert.equal(field().placeholder, "Search Vespin");

  chooseFilter("Inbox");
  assert.equal(field().placeholder, "Search inbox");
  chooseFilter("Commands");
  assert.equal(field().placeholder, "Search commands");
});

/** A window offering Automations and Settings, the places a phone's Search page goes to, and New task, its run recorded. */
function OffersGoTo({ ran }: { ran: string[] }): null {
  useAppCommand(APP_COMMAND.AUTOMATIONS, () => undefined);
  useAppCommand(APP_COMMAND.SETTINGS, () => undefined);
  useAppCommand(APP_COMMAND.NEW_TASK, () => ran.push("New task"));

  return null;
}

test("on a phone the palette is Search's page: Go to before anything is typed, a kind cut to its best few ends its heading in Show all, which chooses it, and the last row starts a task on the words through the window's New task", async () => {
  const started: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(OffersGoTo, { ran: started }))));
  // Note that New task is the window's command, which leaves Settings first, never the Tasks tab's door alone.
  const tasks = tasksControl({ newTask: newTaskControl({ onOpen: () => started.push("door") }) });

  openPalette(
    tasks,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    SHELL_ROOM.NARROW,
  );
  assert.deepEqual(rows(), ["Automations", "Settings"]);

  type("e");

  const showAll = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Show all settings"]',
  );

  assert.ok(showAll, "Settings found more than its best few");
  assert.equal(rows().at(-1), "Start a task: “e”");

  act(() => showAll.click());
  assert.equal(chosenFilter(), "Settings");

  press("Start a task: “e”");
  await settle();
  assert.deepEqual(started, ["New task"]);
});

/** A workspace, a task in it, and that task's agent, which a phone's Search lists under Recent once its page stands. */
const RECENT_WORKSPACE = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const RECENT_TASK = {
  id: "plan-1",
  workspaceId: RECENT_WORKSPACE.id,
  name: "Billing usage alerts",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
};

const RECENT_AGENT: ListedAgent = {
  id: "agent-7",
  taskId: RECENT_TASK.id,
  workspaceId: RECENT_WORKSPACE.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Invoice export",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

/** The agent's Recent row: its name, and its task's beside it. */
const RECENT_AGENT_ROW = "Invoice export · Billing usage alerts";

/** A phone's Search page over the workspace, signed in as `me`, the agent's page standing where `agentId` names it, and the window as `more` says. */
function openPhoneSearch(
  me: string,
  agentId: string | undefined,
  more: Parameters<typeof tasksControl>[0] = {},
): void {
  openPalette(
    tasksControl({
      me,
      workspaces: [RECENT_WORKSPACE],
      workspace: RECENT_WORKSPACE,
      tasks: [RECENT_TASK],
      listedAgents: [RECENT_AGENT],
      agentView: { agentId, onOpen: () => undefined },
      ...more,
    }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    SHELL_ROOM.NARROW,
  );
}

test("on a phone an agent whose page stood is listed under Recent, beside its task's name, and choosing it opens its tab on its task", () => {
  const shown: [string, string][] = [];
  openPhoneSearch("user-ada", RECENT_AGENT.id, {
    onShowAgent: (taskId, agentId) => shown.push([taskId, agentId]),
  });

  assert.ok(rows().includes(RECENT_AGENT_ROW), "the agent opened stands under Recent");

  press(RECENT_AGENT_ROW);
  assert.deepEqual(shown, [[RECENT_TASK.id, RECENT_AGENT.id]]);
});

test("a phone's Recent keeps an agent's tab only while its task's page stands, not the tab its column keeps chosen beneath another place", () => {
  // Note that Lin signs in, so no Recent another case kept under Ada's account stands.
  openPhoneSearch("user-lin", undefined, {
    activeTaskId: RECENT_TASK.id,
    mainTabs: { ...tasksControl().mainTabs, tab: agentTab(RECENT_AGENT.id) },
  });

  assert.ok(!rows().includes(RECENT_AGENT_ROW), "Home stands, so the agent's tab was not opened");
});

test("a phone's Recent lists a Manager opened only while its workspace's Managers are on", () => {
  const manager: ListedAgent = {
    ...RECENT_AGENT,
    id: "manager-1",
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    title: "Relay Manager",
  };

  openPhoneSearch("user-ada", manager.id, { listedAgents: [RECENT_AGENT, manager] });
  assert.ok(!rows().includes("Relay Manager"), "the Managers are off for the workspace");
});

test("⌘K's Agents lists the workspace's Managers first, then its agents beside their tasks, and one chosen opens where it lives", async () => {
  const manager: ListedAgent = {
    ...RECENT_AGENT,
    id: "manager-1",
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    title: "Relay Manager",
    // Note that the agent moved after the Manager, so only its tier puts the Manager first.
    createdAt: 0,
  };

  const opened: string[] = [];
  const shown: [string, string][] = [];
  handState(experimentsOn(EXPERIMENT.MANAGERS));
  writeExperiments(experimentsOn(EXPERIMENT.MANAGERS));
  openPalette(
    tasksControl({
      me: "user-ada",
      workspaces: [RECENT_WORKSPACE],
      workspace: RECENT_WORKSPACE,
      tasks: [RECENT_TASK],
      listedAgents: [RECENT_AGENT, manager],
      agentView: { agentId: undefined, onOpen: (agentId) => opened.push(agentId) },
      onShowAgent: (taskId, agentId) => shown.push([taskId, agentId]),
    }),
  );
  chooseFilter("Agents");
  await settle();
  assert.deepEqual(rows(), ["Relay Manager", RECENT_AGENT_ROW]);

  press("Relay Manager");
  await settle();
  assert.deepEqual(opened, [manager.id], "the Manager opens its own page");

  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });
  type("relay");
  assert.deepEqual(rows(), ["Relay Manager"], "under All, the Manager typed is found");

  type("invoice");
  press(RECENT_AGENT_ROW);
  await settle();
  assert.deepEqual(shown, [[RECENT_TASK.id, RECENT_AGENT.id]], "the agent opens on its task's tab");
});

test("a phone's Recent is the account's: another account signed in on the window lists none of it", () => {
  openPhoneSearch("user-ada", RECENT_AGENT.id);
  assert.ok(rows().includes(RECENT_AGENT_ROW), "Ada's opening stands under her Recent");
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });

  openPhoneSearch("user-grace", undefined);
  assert.ok(!rows().includes(RECENT_AGENT_ROW), "Grace's Recent lists none of Ada's");
});

/** The window behind the palette, running the menu bar's commands, its Back and Forward recorded. */
function MenuWindow({ moves }: { moves: string[] }): null {
  useMenuCommands(true);
  useAppCommand(APP_COMMAND.BACK, () => moves.push("back"));
  useAppCommand(APP_COMMAND.FORWARD, () => moves.push("forward"));

  return null;
}

test("the menu bar's Back and Forward, a mouse's side buttons among them, leave the window behind the palette alone", () => {
  let menuListener: ((command: AppCommand) => void) | undefined;
  fakeAppPlatform({
    onMenuCommand: (listener: (command: AppCommand) => void) => {
      menuListener = listener;

      return () => undefined;
    },
  });
  const moves: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(MenuWindow, { moves }))));
  openPalette();

  act(() => menuListener?.(APP_COMMAND.BACK));
  act(() => menuListener?.(APP_COMMAND.FORWARD));
  assert.deepEqual(moves, []);
  assert.ok(field().isConnected, "the palette still stands");
  assert.equal(chosenFilter(), "All");
});

test("an agent's row hangs its tab's card beside it while the pointer rests on it, and choosing it opens the agent's tab", () => {
  const shown: [string, string][] = [];
  openPalette(
    tasksControl({
      activeTaskId: "plan-1",
      tasks: [
        {
          id: "plan-1",
          workspaceId: "workspace-personal",
          name: "Billing usage alerts",
          createdAt: 1,
          updatedAt: 2,
          repository: null,
        },
      ],
      agents: taskAgentsOf(
        agentsControl({
          agents: [
            {
              id: "agent-7",
              taskId: "plan-1",
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              title: "Invoice export",
              createdAt: 1,
              status: AGENT_STATUS.RUNNING,
              turnId: null,
            },
          ],
          agentIds: ["agent-7"],
        }),
      ),
      onShowAgent: (taskId, agentId) => shown.push([taskId, agentId]),
    }),
  );
  chooseFilter("This task");
  assert.deepEqual(rows(), [
    "Inbox · Billing usage alerts",
    "Invoice export · Billing usage alerts",
    "New browser tab · Billing usage alerts",
  ]);
  const row = document.querySelectorAll<HTMLElement>('[role="option"]')[1];
  assert.ok(row, "the agent is listed");
  restOn(row);
  const card = document.querySelector(".ui-tooltip-card [data-agent-card]");
  assert.equal(card?.querySelector(".ui-hover-card-name")?.textContent, "Invoice export");
  assert.equal(card?.querySelector(".ui-hover-card-corner")?.textContent, undefined);
  assert.ok(
    card?.querySelector('.ui-hover-card-lead .state-glyph[data-state="working"]'),
    "the card's tile wears the working mark in its harness's place",
  );
  press("Invoice export · Billing usage alerts");
  assert.deepEqual(shown, [["plan-1", "agent-7"]]);
});

test("an archived agent of the open task is still found, after the standing ones, saying it is archived, and choosing it opens its tab on the task", () => {
  const shown: string[] = [];

  const agent = (id: string, title: string) => ({
    id,
    taskId: "plan-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  });

  openPalette(
    tasksControl({
      activeTaskId: "plan-1",
      tasks: [
        {
          id: "plan-1",
          workspaceId: "workspace-personal",
          name: "Billing usage alerts",
          createdAt: 1,
          updatedAt: 2,
          repository: null,
        },
      ],
      agents: taskAgentsOf(
        agentsControl({
          agents: [agent("agent-7", "Invoice export")],
          archived: [{ ...agent("agent-8", "Refund export"), archivedAt: 3 }],
          agentIds: ["agent-7"],
        }),
      ),
      onShowAgent: (taskId, agentId) => shown.push(`${taskId}:${agentId}`),
    }),
  );
  chooseFilter("This task");
  assert.deepEqual(rows(), [
    "Inbox · Billing usage alerts",
    "Invoice export · Billing usage alerts",
    "New browser tab · Billing usage alerts",
    "Refund export · Billing usage alerts · Archived",
  ]);

  type("refund");
  assert.deepEqual(rows(), ["Refund export · Billing usage alerts · Archived"]);
  press("Refund export · Billing usage alerts · Archived");
  assert.deepEqual(shown, ["plan-1:agent-8"]);
});

test("an agent's card in ⌘K names the automation that started it, the listed workspace's automations read once around the window", async () => {
  const automation = {
    id: "3f0e6f5c-7d1a-4f6e-9a55-000000000001",
    taskId: null,
    taskName: null,
    workspaceId: "workspace-acme",
    name: "Morning Sentry triage",
    enabled: true,
    pausedReason: null,
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * 1-5", timezone: "UTC" },
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage Sentry." },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: null,
    lastRun: null,
    createdAt: 1,
  } as const;

  fakeAppBridge({});
  fakeActPort({});

  const { holds } = holdAutomations(handHostReads({}).deliverAutomations, {
    [AUTOMATION_FOLLOW.WORKSPACE]: () => ({ rows: [automation] }),
  });

  // The agent the automation's run started, on the open plan, as the list followed live holds it.
  const run = {
    id: "agent-7",
    taskId: "plan-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Invoice export",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    automationId: automation.id,
  };

  const tasks = tasksControl({
    activeTaskId: "plan-1",
    workspace: {
      id: "workspace-acme",
      name: "Acme",
      slug: "acme",
      role: WORKSPACE_ROLE.MEMBER,
      github: null,
    },
    tasks: [
      {
        id: "plan-1",
        workspaceId: "workspace-acme",
        name: "Billing usage alerts",
        createdAt: 1,
        updatedAt: 2,
        repository: null,
      },
    ],
    agents: taskAgentsOf(agentsControl({ agents: [run], agentIds: [run.id] }), "plan-1"),
    listedAgents: [listedAgent(run)],
  });

  /** The words "Started by" says on the agent's row's card in ⌘K. */
  const startedBy = async (): Promise<string | null | undefined> => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    roots.push(root);

    const palette = createElement(WindowPalette, {
      available: true,
      tab: PANEL_TAB.TASKS,
      onTabChange: () => undefined,
      tasks,
      settings: {
        rows: {
          settings: settingsView(),
          accountDrawn: true,
          capabilities: DESKTOP_CAPABILITIES,
        },
        capabilities: DESKTOP_CAPABILITIES,
        onViewChange: () => undefined,
      },
    });

    act(() =>
      root.render(
        withExperiments(
          experimentsOn(EXPERIMENT.DESCRIPTIONS),
          windowRouter().provide(
            overEveryTask(tasks, createElement(ListedAutomations, { tasks, children: palette })),
          ),
        ),
      ),
    );
    await act(async () => {
      for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
    });
    act(() => {
      assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
    });
    chooseFilter("This task");

    const row = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
      each.textContent?.includes("Invoice export"),
    );

    assert.ok(row, "the agent is listed");

    // Note that the card names the automation once the workspace's automations reach their query, each rest drawing it afresh.
    const words = await vi.waitFor(() => {
      restOn(row);

      const named = document.querySelector(
        ".ui-tooltip-card .ui-hover-card-row [data-actor-ref]",
      )?.textContent;

      assert.ok(named, "the card names who started the agent");

      return named;
    });

    act(() => root.unmount());
    document.body.innerHTML = "";

    return words;
  };

  assert.equal(await startedBy(), "Morning Sentry triage");
  assert.deepEqual(
    holds.map(({ held }) => held),
    [{ kind: AUTOMATION_FOLLOW.WORKSPACE, id: "workspace-acme" }],
  );
});

test("an agent's Pull request row is named as its tab is, by its pull request's number and title, with the agent beside it, and is found by that number, that title, and the agent's name", () => {
  const agent = {
    id: "agent-7",
    taskId: "plan-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Invoice export",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };

  const plan = {
    id: "plan-1",
    workspaceId: "workspace-personal",
    name: "Billing usage alerts",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
  };

  const pullRequest = {
    number: 42,
    title: "Export invoices as CSV",
    url: "https://github.com/acme/billing/pull/42",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 120,
    deletions: 8,
    changedFiles: 4,
  };

  // The plan, its line for the agent's pull request, which its row is offered from, and the agent's pull request, as the list followed live holds them.
  listed = standingTaskList({
    tasks: [plan],
    taskPullRequests: [
      { taskId: "plan-1", pullRequests: [taskLineOf(42, "acme/billing", agent.id)] },
    ],
    agentPullRequests: [{ agentId: agent.id, taskId: "plan-1", pullRequest }],
  });
  openPalette(
    tasksControl({
      activeTaskId: "plan-1",
      tasks: [plan],
      agents: taskAgentsOf(
        agentsControl({
          agents: [agent],
          agentIds: [agent.id],
        }),
        "plan-1",
      ),
    }),
  );
  const changes = "#42 Export invoices as CSV · Invoice export · Billing usage alerts";
  type("#42");
  assert.ok(rows().includes(changes), "found by its pull request's number");
  type("CSV");
  assert.ok(rows().includes(changes), "found by its pull request's title");
  type("Invoice export");
  assert.ok(rows().includes(changes), "found by its agent's name");
});

test("while an agent's page holds the side panel, ⌘K offers none of the open plan's panel tabs, workers, Changes, or files, which would open beside the agent", () => {
  const agent = {
    id: "agent-7",
    taskId: "plan-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Invoice export",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };

  const control = tasksControl({});
  const read: string[] = [];
  openPalette(
    tasksControl({
      activeTaskId: DOCUMENT_TASK.id,
      tasks: [
        {
          id: DOCUMENT_TASK.id,
          workspaceId: DOCUMENT_TASK.workspaceId,
          name: DOCUMENT_TASK.name,
          createdAt: 1,
          updatedAt: 2,
          repository: "acme/relay",
        },
      ],
      region: { kind: TASK_REGION.READY, task: { ...DOCUMENT_TASK, repository: "acme/relay" } },
      agentView: { ...control.agentView, agentId: "agent-page-1" },
      agents: taskAgentsOf(
        agentsControl({
          agents: [agent],
          agentIds: [agent.id],
          pullRequests: new Map([
            [
              agent.id,
              {
                number: 42,
                title: "Export invoices as CSV",
                url: "https://github.com/acme/billing/pull/42",
                state: PULL_REQUEST_STATE.OPEN,
                checks: CHECK_SUMMARY.PASSING,
                additions: 120,
                deletions: 8,
                changedFiles: 4,
              },
            ],
          ]),
        }),
      ),
    }),
    (taskId) => {
      read.push(taskId);

      return Promise.reject(new Error("not read here"));
    },
  );

  type("#42");
  const changes = rows().filter((row) => row.startsWith("Pull request"));
  chooseFilter("Files");
  type("index");
  const notice = document.querySelector(".ui-note-line")?.textContent;

  assert.deepEqual(changes, []);
  assert.deepEqual(read, [], "the hidden task's files are not read");
  assert.equal(notice, "Open a task with a repository to search its files.");
});

/** The palette over the plan with a repository, or over the Inbox in front of it with `chosen` chosen there, each file it opens recorded. */
async function paletteOverPanel(inbox: { chosen: InboxChoice | undefined } | undefined): Promise<{
  opened: string[];
  pulls: string[];
}> {
  const agent = {
    id: "agent-7",
    taskId: DOCUMENT_TASK.id,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Invoice export",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };

  const opened: string[] = [];
  const base = tasksControl();

  const plan = {
    id: DOCUMENT_TASK.id,
    workspaceId: DOCUMENT_TASK.workspaceId,
    name: DOCUMENT_TASK.name,
    createdAt: 1,
    updatedAt: 2,
    repository: "acme/relay",
  };

  const pullRequest = {
    number: 42,
    title: "Export invoices as CSV",
    url: "https://github.com/acme/billing/pull/42",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 120,
    deletions: 8,
    changedFiles: 4,
  };

  // The plan, its line for the agent's pull request, which its row is offered from, and the agent's pull request, as the list followed live holds them.
  listed = standingTaskList({
    tasks: [plan],
    taskPullRequests: [
      { taskId: DOCUMENT_TASK.id, pullRequests: [taskLineOf(42, "acme/billing", agent.id)] },
    ],
    agentPullRequests: [{ agentId: agent.id, taskId: DOCUMENT_TASK.id, pullRequest }],
  });

  const tasks = tasksControl({
    activeTaskId: DOCUMENT_TASK.id,
    tasks: [plan],
    region: { kind: TASK_REGION.READY, task: { ...DOCUMENT_TASK, repository: "acme/relay" } },
    sidePanel: { ...base.sidePanel, onOpenFile: (ref) => opened.push(ref.path) },
    agents: taskAgentsOf(
      agentsControl({
        agents: [agent],
        agentIds: [agent.id],
      }),
      DOCUMENT_TASK.id,
    ),
  });

  handState(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  openPalette(
    tasks,
    () =>
      Promise.resolve({
        folder: {
          path: "",
          repository: "acme/relay",
          branch: "main",
          entries: [{ name: "accept.ts", kind: TASK_TREE_ENTRY.FILE }],
          truncated: false,
        },
      }),
    DESKTOP_CAPABILITIES,
    PANEL_TAB.TASKS,
    inbox === undefined ? undefined : ROUTED_PLACE.INBOX,
    inbox === undefined
      ? undefined
      : `/acme/inbox${inbox.chosen === undefined ? "" : `/${inbox.chosen.itemId}`}`,
    inbox?.chosen,
  );
  type("#42");
  const pulls = rows().filter((row) => row.startsWith("#42"));
  chooseFilter("Files");
  type("accept");
  // Note that the files land through a query, so they are looked for once the palette no longer reads them.
  await vi.waitFor(() => assert.notEqual(emptyLine(), "Reading the repository's files"));

  if (rows().includes("accept.ts")) press("accept.ts");

  return { opened, pulls };
}

/** The plan's line for a pull request its agent opened, as the task list carries it. */
function taskLineOf(number: number, repository: string, agentId: string): TaskPullRequestLine {
  return {
    number,
    title: "Export invoices as CSV",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.PASSING,
    additions: 120,
    deletions: 8,
    url: `https://github.com/${repository}/pull/${number}`,
    agentId,
  };
}

/** The Pull request row of the plan's agent, as `paletteOverPanel` finds it by its number. */
const PULL = `#42 Export invoices as CSV · Invoice export · ${DOCUMENT_TASK.name}`;

test("over the Inbox with nothing chosen, whose side panel has no task, ⌘K offers none of the plan's files behind it; on the plan, or over an item of it, a file or a pull request found opens", async () => {
  assert.deepEqual(await paletteOverPanel(undefined), { opened: ["accept.ts"], pulls: [PULL] });
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  assert.deepEqual(
    await paletteOverPanel({ chosen: { taskId: DOCUMENT_TASK.id, itemId: "item-1" } }),
    { opened: ["accept.ts"], pulls: [PULL] },
  );
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  assert.deepEqual(await paletteOverPanel({ chosen: undefined }), { opened: [], pulls: [] });
});

test("a file found wears its type's look, hangs the file's card, and opens through the panel's one door for a file, naming the file alone", async () => {
  const path = "src/invites/accept.ts";
  const opened: unknown[][] = [];
  const base = tasksControl();

  const sidePanel: SidePanelControl = {
    ...base.sidePanel,
    onOpenFile: (...asked) => opened.push(asked),
  };

  const tasks = tasksControl({
    activeTaskId: "plan-1",
    tasks: [
      {
        id: "plan-1",
        workspaceId: "workspace-personal",
        name: "Teammate invitations",
        createdAt: 1,
        updatedAt: 2,
        repository: "acme/relay",
      },
    ],
    sidePanel,
  });

  openPalette(tasks, () =>
    Promise.resolve({
      folder: {
        path: "",
        repository: "acme/relay",
        branch: "main",
        entries: [{ name: path, kind: TASK_TREE_ENTRY.FILE }],
        truncated: false,
      },
    }),
  );
  chooseFilter("Files");
  await vi.waitFor(() => assert.deepEqual(rows(), ["accept.ts · src/invites"]));

  const row = document.querySelector<HTMLElement>('[role="option"]');
  // Note that the icon is drawn once the file tree bundle it rides in has landed in the row.
  await vi.waitFor(() =>
    assert.equal(
      row?.querySelector(".ui-combobox-option-glyph svg")?.outerHTML,
      renderToStaticMarkup(withQueryClient(fileLook(path).icon)),
      "the row wears the file's type icon",
    ),
  );
  restOn(row ?? assert.fail("the row is drawn"));
  const card = document.querySelector(".ui-tooltip-card [data-file-card]");
  assert.equal(card?.querySelector(".ui-hover-card-name")?.textContent, path);

  press("accept.ts · src/invites");
  assert.deepEqual(opened, [[{ path }]]);
});

test("a task's row hangs the task's card beside it while the pointer rests on it, as its sidebar row does", () => {
  openPalette(
    tasksControl({
      tasks: [
        {
          id: "plan-1",
          workspaceId: "workspace-personal",
          name: "Billing usage alerts",
          createdAt: 1,
          updatedAt: 2,
          repository: "acme/billing",
        },
      ],
    }),
  );
  chooseFilter("Tasks");
  const row = document.querySelector<HTMLElement>('[role="option"]');
  assert.ok(row, "the task is listed");
  restOn(row);
  const card = document.querySelector(".ui-tooltip-card [data-task-card]");
  assert.ok(card, "the task's card is hung");
  assert.equal(card.querySelector(".ui-hover-card-name")?.textContent, "Billing usage alerts");
});

test("a task's row ends as its sidebar row does, who is on it then an agent at work, and is found by its key", () => {
  const acme = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

  const listed = (number: number, name: string): TaskSummary => ({
    id: `plan-${number}`,
    workspaceId: acme.id,
    name,
    number,
    createdAt: 1,
    updatedAt: number,
    repository: "acme/billing",
  });

  const worked: TaskSummary = {
    ...listed(12, "Billing usage alerts"),
    agents: {
      total: 1,
      working: 1,
      pullRequestTotal: 0,
    },
  };

  openPalette(
    tasksControl({
      workspace: acme,
      workspaces: [acme],
      tasks: [worked, listed(7, "Invoice export")],
    }),
  );
  chooseFilter("Tasks");

  /** Each row's end, its marks in order: the face's kind, then how its agents stand. */
  const ends = () =>
    [...document.querySelectorAll('[role="option"] .ui-combobox-option-hint')].map((hint) =>
      [...hint.querySelectorAll(".actor-mark, .task-agents-mark")].map(
        (mark) => mark.getAttribute("data-kind") ?? mark.getAttribute("data-task-agents"),
      ),
    );

  assert.deepEqual(ends(), [["unassigned", "working"], ["unassigned"]]);
  type("ACME-12");
  assert.deepEqual(rows(), ["Billing usage alerts · billing · ACME-12"]);
});

test("a task's row in ⌘K says its agents stopped once only its agents moved, while the palette stands open", () => {
  const acme = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

  const withAgentsAt = (working: number): TaskSummary => ({
    id: "plan-12",
    workspaceId: acme.id,
    name: "Billing usage alerts",
    number: 12,
    createdAt: 1,
    updatedAt: 1,
    repository: "acme/billing",
    agents: { total: 1, working, pullRequestTotal: 0 },
  });

  listed = standingTaskList({ tasks: [withAgentsAt(1)] });
  openPalette(tasksControl({ workspace: acme, workspaces: [acme], tasks: [withAgentsAt(1)] }));
  chooseFilter("Tasks");

  const marks = () =>
    [...document.querySelectorAll('[role="option"] .task-agents-mark')].map((mark) =>
      mark.getAttribute("data-task-agents"),
    );

  assert.deepEqual(marks(), ["working"]);
  act(() => listed?.stand({ tasks: [withAgentsAt(0)] }));
  assert.deepEqual(marks(), []);
});

test("an agent pressed on a task's card in ⌘K over Settings leaves the palette for the tasks and opens the agent's tab, as a row does", () => {
  const shown: [string, string][] = [];

  const task = {
    id: "plan-1",
    workspaceId: "workspace-personal",
    name: "Billing usage alerts",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    agents: {
      total: 1,
      working: 1,
      pullRequestTotal: 0,
    },
  };

  // The task and its agent, as the list followed live holds them.
  listed = standingTaskList({
    tasks: [task],
    taskAgents: [
      listedAgent({
        id: "agent-7",
        taskId: "plan-1",
        title: "Invoice export",
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        status: AGENT_STATUS.RUNNING,
        createdAt: 1,
        turnId: null,
      }),
    ],
  });

  const sent = openPalette(
    tasksControl({
      tasks: [task],
      onShowAgent: (taskId, agentId) => shown.push([taskId, agentId]),
    }),
    undefined,
    DESKTOP_CAPABILITIES,
    PANEL_TAB.SETTINGS,
  );

  chooseFilter("Tasks");
  const row = document.querySelector<HTMLElement>('[role="option"]');
  assert.ok(row, "the task is listed");
  restOn(row);

  const agent = document.querySelector<HTMLElement>(
    ".ui-tooltip-card [data-task-card-agent] button",
  );

  assert.ok(agent, "the task's card names its agent");
  act(() => agent.click());
  assert.deepEqual(shown, [["plan-1", "agent-7"]]);
  assert.deepEqual(sent.tabs, [PANEL_TAB.TASKS], "the window leaves Settings for the tasks");
  assert.equal(paletteShown(), false, "the palette is put away");
});

test("Search lists the listed workspace's tasks first, then every other workspace's, each naming its workspace by its tile and name and found by it", () => {
  const personal = {
    id: "workspace-personal",
    name: "Personal",
    role: WORKSPACE_ROLE.OWNER,
    github: null,
  };

  const northwind = {
    id: "workspace-northwind",
    name: "Northwind",
    role: WORKSPACE_ROLE.MEMBER,
    github: null,
  };

  const task = (id: string, workspaceId: string, repository: string | null) => ({
    id,
    workspaceId,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository,
  });

  openPalette(
    tasksControl({
      workspaces: [personal, northwind],
      workspace: personal,
      tasks: [
        task("Checkout retries", northwind.id, "northwind/shop"),
        task("Dotfiles sync", personal.id, null),
      ],
    }),
  );
  chooseFilter("Tasks");
  const listed = rows();
  type("northwind");

  assert.deepEqual(listed, ["Dotfiles sync", "Checkout retries · Northwind · shop"]);
  assert.deepEqual(rows(), ["Checkout retries · Northwind · shop"]);
  assert.equal(
    document.querySelector(
      ".ui-combobox-option-detail .workspace-ref .ui-avatar[data-outline='tile']",
    )?.textContent,
    "N",
    "the other workspace is named by its tile and its name",
  );
});

test("a task's row says its repository by its name, as the Tasks list's row does, both owner and name where two listed repositories share the name", () => {
  const acme = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

  const task = (number: number, name: string, repository: string) => ({
    id: `task-${number}`,
    workspaceId: acme.id,
    number,
    name,
    createdAt: 1,
    updatedAt: 10 - number,
    repository,
  });

  openPalette(
    tasksControl({
      workspaces: [acme],
      workspace: acme,
      tasks: [
        task(1, "Invoice export", "acme/billing"),
        task(2, "Login page", "acme/web"),
        task(3, "Docs site", "oss/web"),
      ],
    }),
  );
  chooseFilter("Tasks");

  assert.deepEqual(rows(), [
    "Invoice export · billing · ACME-1",
    "Login page · acme/web · ACME-2",
    "Docs site · oss/web · ACME-3",
  ]);
});

test("a task's row ends with its key, which marks what the query typed, a key typed whole in any case lists its task first, ahead of a longer key it begins, and choosing it opens the task", () => {
  const stage = { id: "workspace-stage", name: "Stage", role: WORKSPACE_ROLE.OWNER, github: null };

  const task = (number: number, name: string) => ({
    id: `task-${number}`,
    workspaceId: stage.id,
    number,
    name,
    createdAt: 1,
    updatedAt: 1,
    repository: "stage/luke",
  });

  const sent: string[] = [];
  openPalette(
    tasksControl({
      workspaces: [stage],
      workspace: stage,
      tasks: [task(421, "Cut the release"), task(42, "Billing usage alerts from the meter")],
      onResume: (taskId) => {
        sent.push(taskId);
      },
    }),
  );
  chooseFilter("Tasks");
  type("stag-42");

  assert.deepEqual(rows(), [
    "Billing usage alerts from the meter · luke · STAG-42",
    "Cut the release · luke · STAG-421",
  ]);
  type("STAG-421");
  assert.deepEqual(rows()[0], "Cut the release · luke · STAG-421");
  assert.equal(
    document.querySelector('[role="option"] [data-task-key] .search-match')?.textContent,
    "STAG-421",
    "the key the query typed is marked in the row, so it says why the task was found",
  );
  press("Cut the release · luke · STAG-421");
  assert.deepEqual(sent, ["task-421"]);
});

test("a task's row with a key starts as one without does, its glyph then its name, so the list's names line up", () => {
  const stage = { id: "workspace-stage", name: "Stage", role: WORKSPACE_ROLE.OWNER, github: null };

  const task = (id: string, name: string, number?: number) => ({
    id,
    workspaceId: stage.id,
    ...(number !== undefined && { number }),
    name,
    createdAt: 1,
    updatedAt: 1,
    repository: "stage/luke",
  });

  openPalette(
    tasksControl({
      workspaces: [stage],
      workspace: stage,
      tasks: [task("keyed", "Billing export", 42), task("plain", "Usage alerts")],
    }),
  );
  chooseFilter("Tasks");

  const starts = [...document.querySelectorAll('[role="option"]')].map((row) =>
    row.firstElementChild?.classList.contains("ui-combobox-option-glyph"),
  );

  assert.deepEqual(starts, [true, true], "no row is pushed right by a key that leads it");
  assert.equal(document.querySelectorAll("[data-task-key]").length, 1);
});

test("a task wears who is on it at its row's end, a teammate by face, no one on the dashed mark, the reader nothing, and is found by its assignee's name or its creator's, which the row then says", () => {
  const charles = { userId: "user-charles", name: "Charles Pan" };
  const dean = { userId: "user-dean", name: "Dean Stratakos" };
  const priya = { userId: "user-priya", name: "Priya Raman" };

  const task = (id: string, by: typeof dean, assignee?: typeof dean) => ({
    id,
    workspaceId: "workspace-personal",
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: "acme/relay",
    ownerId: by.userId,
    createdBy: by,
    ...(assignee === undefined ? undefined : { assignee }),
  });

  openPalette(
    tasksControl({
      me: dean.userId,
      tasks: [
        task("Retry budget", dean, charles),
        task("Rate limits", charles, dean),
        task("Cache keys", priya),
      ],
    }),
  );
  chooseFilter("Tasks");

  const marks = () =>
    [...document.querySelectorAll('[role="option"]')].map((row) => {
      const mark = row.querySelector(".ui-combobox-option-hint .actor-mark");

      return mark === null ? null : [mark.getAttribute("data-kind"), mark.textContent];
    });

  assert.deepEqual(rows(), ["Retry budget · relay", "Rate limits · relay", "Cache keys · relay"]);
  // Charles is on Retry budget, Dean, the reader, on Rate limits, though Charles made it, and no one on Cache keys.
  assert.deepEqual(marks(), [["person", "C"], null, ["unassigned", ""]]);

  const hints = [...document.querySelectorAll('[role="option"]')].map(
    (row) => row.querySelector(".ui-combobox-option-hint")?.textContent ?? "",
  );

  assert.match(hints[0] ?? "", /\(assigned to Charles Pan\)/u);
  assert.match(hints[2] ?? "", /\(unassigned\)/u);
  type("charles");
  assert.deepEqual(rows(), [
    "Retry budget · relay · Charles Pan",
    "Rate limits · relay · Charles Pan",
  ]);
  type("priya");
  assert.deepEqual(rows(), ["Cache keys · relay · Priya Raman"]);
  // A query the task's own words answer leaves the name unsaid, and letters in order find no task.
  type("retry");
  assert.deepEqual(rows(), ["Retry budget · relay"]);
  type("chrls");
  assert.deepEqual(rows(), []);
});

test("a task whose assignee and creator share a first name says the one the whole query names", () => {
  const pan = { userId: "user-charles", name: "Charles Pan" };
  const ward = { userId: "user-ward", name: "Charles Ward" };
  openPalette(
    tasksControl({
      me: "user-dean",
      tasks: [
        {
          id: "Audit trail",
          workspaceId: "workspace-personal",
          name: "Audit trail",
          createdAt: 1,
          updatedAt: 1,
          repository: "acme/relay",
          ownerId: pan.userId,
          createdBy: pan,
          assignee: ward,
        },
      ],
    }),
  );
  chooseFilter("Tasks");

  type("charles pan");
  assert.deepEqual(rows(), ["Audit trail · relay · Charles Pan"]);
  type("charles");
  assert.deepEqual(rows(), ["Audit trail · relay · Charles Ward"]);
});

test("Search lists the pinned tasks first, the newest pinned first whenever each was started, then the rest", () => {
  const task = (id: string, createdAt: number, pinnedAt?: number) => ({
    id,
    workspaceId: "workspace-personal",
    name: id,
    createdAt,
    updatedAt: createdAt,
    repository: "acme/relay",
    ...(pinnedAt === undefined ? undefined : { pinnedAt }),
  });

  // Note that the task pinned last was started first, so the order the list was started in would stand it second.
  openPalette(
    tasksControl({
      tasks: [
        task("Rate limits", 3),
        task("Invite emails", 2, 20),
        task("Audit log export", 1, 30),
      ],
    }),
  );
  chooseFilter("Tasks");

  assert.deepEqual(rows(), [
    "Audit log export · relay",
    "Invite emails · relay",
    "Rate limits · relay",
  ]);
});

test("a task a coding agent made says who in its detail and is found by it, but wears who is on it rather than its maker", () => {
  const dean = { userId: "user-dean", name: "Dean Stratakos" };

  // Note that each is started after the next, as the list the host hands lists them newest started first.
  const task = (id: string, createdAt: number, origin?: TaskSummary["origin"]) => ({
    id,
    workspaceId: "workspace-personal",
    name: id,
    createdAt,
    updatedAt: 1,
    repository: "acme/relay",
    ownerId: dean.userId,
    createdBy: dean,
    assignee: dean,
    ...(origin === undefined ? undefined : { origin }),
  });

  openPalette(
    tasksControl({
      me: dean.userId,
      tasks: [
        task("Invite emails", 3, { actor: DESCRIPTION_ACTOR.AGENT, agentId: "agent-gone" }),
        task("Rate limits", 1),
      ],
    }),
  );
  chooseFilter("Tasks");

  const marks = () =>
    [...document.querySelectorAll('[role="option"]')].map(
      (row) =>
        row.querySelector(".ui-combobox-option-hint .actor-mark")?.getAttribute("data-kind") ??
        null,
    );

  assert.deepEqual(rows(), ["Invite emails · relay · by Agent", "Rate limits · relay"]);
  assert.deepEqual(marks(), [null, null]);
  type("agent");
  assert.deepEqual(rows(), ["Invite emails · relay · by Agent"]);
});

/** Offers ⌘K's own Show my tasks, as the sidebar does while it would change the list, and records each run. */
function OffersMyTasks({ ran }: { ran: string[] }): null {
  useAppCommand(APP_COMMAND.SHOW_MY_TASKS, () => ran.push("show my tasks"));

  return null;
}

test("a command ⌘K alone offers, the sidebar's Show my tasks, is listed by its name with no chord and runs from its row", () => {
  const ran: string[] = [];
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(OffersMyTasks, { ran }))));
  openPalette();
  type("my tasks");
  assert.ok(rows().includes("Show my tasks"), "Show my tasks is listed");
  const row = [...document.querySelectorAll('[role="option"]')][rows().indexOf("Show my tasks")];
  assert.equal(row?.querySelector(".ui-combobox-option-hint"), null, "no chord is printed");
  press("Show my tasks");
  assert.deepEqual(ran, ["show my tasks"]);
});

/** Offers two commands whose only key is Esc, as Settings and an agent's threads do while they stand, and records each run. */
function OffersEscapes({ ran }: { ran: string[] }): null {
  useAppCommand(APP_COMMAND.EXIT_SETTINGS, () => ran.push("exit settings"));
  useAppCommand(APP_COMMAND.EXIT_AGENT_THREADS, () => ran.push("back to transcript"));

  return null;
}

test("a command whose only key is Esc is no row in ⌘K, though it is still offered", () => {
  const ran: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(OffersEscapes, { ran }))));
  openPalette();
  chooseFilter("Commands");
  type("exit settings");
  assert.equal(rows().includes("Exit settings"), false);
  type("back to transcript");
  assert.equal(rows().includes("Back to transcript"), false);
  assert.ok(appCommandOffered(APP_COMMAND.EXIT_SETTINGS), "Exit settings is still offered");
});

/** The chord's glyphs at the end of the palette's row listed as exactly these words, or nothing where it prints none. */
function rowChord(listed: string): string | null {
  const row = document.querySelectorAll('[role="option"]')[rows().indexOf(listed)];
  assert.ok(row, `${listed} is listed`);

  return row.querySelector(".ui-shortcut")?.textContent ?? null;
}

/** The chord's glyphs at the end of the open menu's item that says exactly these words, or nothing where it prints none. */
function itemChord(label: string): string | null {
  const item = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(
    (each) => each.querySelector(".ui-menu-item-label")?.textContent === label,
  );

  assert.ok(item, `the menu offers ${label}`);

  return item.querySelector(".ui-shortcut")?.textContent ?? null;
}

test("a task's command wears the same chord in ⌘K as in the open task's Plan tab ⋯, ⌘K saying a chord several things share by its table's words, and Mark done wearing none", async () => {
  // The task's own workspace is the one listed, whose Descriptions names ⌥⌘C's row.
  const listed = {
    id: DOCUMENT_TASK.workspaceId,
    name: "Personal",
    role: WORKSPACE_ROLE.OWNER,
    github: null,
  };

  const tasks = tasksControl({
    workspaces: [listed],
    workspace: listed,
    page: TASKS_PAGE.TASK,
    activeTaskId: DOCUMENT_TASK.id,
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    sidePanel: { ...tasksControl().sidePanel, open: true, tab: SIDE_PANEL_TAB.DESCRIPTION },
  });

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  handState(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  act(() =>
    root.render(
      withQueryClient(
        windowRouter().provide(createElement(DesktopTasks, { looks: NO_LOOKS, tasks })),
      ),
    ),
  );
  // The document arrives a few microtasks after the window first draws.
  await settle();
  openPalette(tasks, undefined, DESKTOP_CAPABILITIES, PANEL_TAB.TASKS);
  type("permanently delete");
  const deleteKeys = rowChord("Permanently delete");
  type("mark done");
  const doneKeys = rowChord("Mark done");
  type("copy description");
  const copyKeys = rowChord("Copy description or transcript");
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K closes");
  });

  // The task's menu is its name's right-click in the topbar; Mark done is the details' status chip's there, and a row's.
  openTaskMenu(host);
  assert.equal(deleteKeys, "⌘⌫");
  assert.equal(itemChord("Permanently delete"), deleteKeys);
  assert.equal(doneKeys, null);
  assert.equal(copyKeys, "⌥⌘C");
  assert.equal(itemChord("Copy description"), copyKeys);
});

test("an agent tab's right-click words and keys Close and Show terminal as ⌘K does, ⌘K naming the tab where the menu says the verb alone", async () => {
  fakeAppBridge({});
  fakeActPort({});
  handCapabilities(DESKTOP_CAPABILITIES);

  const tasks = tasksControl({
    ...ON_AGENT_TAB,
    mainTabs: {
      ...ON_AGENT_TAB.mainTabs,
      tabs: [agentTab(LINKED_AGENT)],
      openAgents: [LINKED_AGENT],
    },
  });

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withExperiments(
        experimentsOn(EXPERIMENT.DESCRIPTIONS),
        windowRouter().provide(createElement(DesktopTasks, { looks: NO_LOOKS, tasks })),
      ),
    ),
  );
  // The document arrives a few microtasks after the window first draws.
  await settle();
  openPalette(tasks);
  type("close tab");
  const closeKeys = rowChord("Close tab");
  type("show terminal");
  const terminalKeys = rowChord("Show terminal");
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K closes");
  });

  const tab = host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  assert.ok(tab, "the agent's tab is chosen");
  act(() => {
    tab.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 20 }),
    );
  });
  assert.equal(closeKeys, "⌘W");
  assert.equal(itemChord("Close"), closeKeys);
  assert.equal(terminalKeys, "⌘J");
  assert.equal(itemChord("Show terminal"), terminalKeys);
});

/** Main's clipboard, keeping each copy the window asks of it. */
function installClipboard(): string[] {
  const copied: string[] = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });

  return copied;
}

/** The toasts the window raises, drawn as the window draws them. */
function drawToasts(): void {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(ToastHost))));
}

const LINKED_AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

/** One of its workers' tab in the side panel, which a link names under the agent. */
const LINKED_WORKER = subagentTab("call-1", { agent: LINKED_AGENT, task: "Read the logs" });

/** A task drawn in Acme, its agent's tab chosen in the work column and the agent named. */
const ON_AGENT_TAB: TasksControl = tasksControl({
  page: TASKS_PAGE.TASK,
  activeTaskId: DOCUMENT_TASK.id,
  region: {
    kind: TASK_REGION.READY,
    task: { ...DOCUMENT_TASK, workspaceId: "workspace-acme" },
  },
  workspaces: [
    { id: "workspace-acme", name: "Acme", slug: "acme", role: WORKSPACE_ROLE.MEMBER, github: null },
  ],
  mainTabs: { ...tasksControl().mainTabs, tab: agentTab(LINKED_AGENT) },
  agents: taskAgentsOf(
    agentsControl({
      agents: [
        {
          id: LINKED_AGENT,
          taskId: DOCUMENT_TASK.id,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          title: "Expire old invites",
          createdAt: 3,
          status: AGENT_STATUS.RUNNING,
          turnId: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32",
        },
      ],
      agentIds: [LINKED_AGENT],
    }),
  ),
});

test("on a task's agent's tab, ⌘K offers Copy link to the agent, wearing ⇧⌘C, then to the task, and choosing one copies its link and says Link copied", async () => {
  const copied = installClipboard();
  drawToasts();
  openPalette(ON_AGENT_TAB);
  type("copy link");
  const listed = rows().filter((row) => row.startsWith("Copy link to "));
  const chord = document.querySelector('[role="option"] .ui-combobox-option-hint')?.textContent;

  press("Copy link to agent · Expire old invites");
  await act(async () => undefined);

  assert.deepEqual(listed, [
    "Copy link to agent · Expire old invites",
    `Copy link to task · ${DOCUMENT_TASK.name}`,
  ]);
  assert.equal(chord, "⇧⌘C");
  assert.deepEqual(copied, [`https://vespin.dev/acme/agent/${LINKED_AGENT}`]);
  assert.equal(newestToastSays(), "Link copied");
});

test("⇧⌘C copies the link of what is open, the most specific first: the Inbox's item over the Inbox, an automation over the list, the task under its tabs", async () => {
  const copied = installClipboard();
  const automationId = "6e2f3a4b-5c6d-4e7f-8a91-92a3b4c5d6e7";
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
  const listed = { workspaces: ON_AGENT_TAB.workspaces, workspace: ON_AGENT_TAB.workspaces[0] };

  for (const [tasks, place, at] of [
    [ON_AGENT_TAB, undefined, undefined],
    [tasksControl(listed), ROUTED_PLACE.INBOX, `/acme/inbox/${itemId}`],
    [tasksControl(listed), ROUTED_PLACE.AUTOMATIONS, `/acme/automation/${automationId}`],
  ] as const) {
    const held = place === ROUTED_PLACE.INBOX ? { agentId: LINKED_AGENT, itemId } : undefined;
    openPalette(tasks, undefined, undefined, undefined, place, at, held);
    act(() => {
      runAppCommand(APP_COMMAND.COMMAND_PALETTE);
      runAppCommand(APP_COMMAND.COPY_LINK);
    });
    await act(async () => undefined);
    act(() => {
      for (const root of roots.splice(0)) root.unmount();
    });
  }

  assert.deepEqual(copied, [
    `https://vespin.dev/acme/agent/${LINKED_AGENT}`,
    `https://vespin.dev/acme/inbox/${itemId}`,
    `https://vespin.dev/acme/automation/${automationId}`,
  ]);
});

test("on a person's page ⌘K offers Copy link to profile and ⇧⌘C copies their page's link in the workspace it opened in", async () => {
  const copied = installClipboard();
  const [acme] = ON_AGENT_TAB.workspaces;
  openPalette(
    tasksControl({
      workspaces: ON_AGENT_TAB.workspaces,
      workspace: acme,
    }),
    undefined,
    undefined,
    undefined,
    ROUTED_PLACE.PERSON,
    "/acme/person/user-charles",
  );
  type("copy link");
  const listed = rows().filter((row) => row.startsWith("Copy link to "));
  act(() => runAppCommand(APP_COMMAND.COPY_LINK));
  await act(async () => undefined);

  assert.deepEqual(listed, ["Copy link to profile"]);
  assert.deepEqual(copied, ["https://vespin.dev/acme/person/user-charles"]);
});

test("on the home page nothing has a link, so ⇧⌘C is not offered and ⌘K lists no Copy link", () => {
  openPalette(tasksControl());
  type("copy link");

  assert.deepEqual(
    rows().filter((row) => row.startsWith("Copy link to ")),
    [],
  );
  assert.equal(appCommandOffered(APP_COMMAND.COPY_LINK), false);
});

test("with the side panel filling the window over an agent's tab, ⇧⌘C copies the panel's tab, which is what shows", async () => {
  const copied = installClipboard();
  openPalette(
    tasksControl({
      ...ON_AGENT_TAB,
      sidePanel: {
        ...ON_AGENT_TAB.sidePanel,
        open: true,
        fullScreen: true,
        tab: LINKED_WORKER,
      },
    }),
  );
  act(() => {
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
    runAppCommand(APP_COMMAND.COPY_LINK);
  });
  await act(async () => undefined);

  assert.deepEqual(copied, [
    `https://vespin.dev/acme/agent/${LINKED_AGENT}/worker/${LINKED_WORKER.subagent}`,
  ]);
});

test("⌘K pressed with the keyboard in the side panel offers its tab's link first, wearing ⇧⌘C, as ⇧⌘C there copies", () => {
  const panel = document.body.appendChild(document.createElement("div"));
  panel.className = "side-panel";
  const field = panel.appendChild(document.createElement("button"));
  field.focus();
  openPalette(
    tasksControl({
      ...ON_AGENT_TAB,
      sidePanel: { ...ON_AGENT_TAB.sidePanel, open: true, tab: LINKED_WORKER },
    }),
  );
  type("copy link");
  const chord = document.querySelector('[role="option"] .ui-combobox-option-hint')?.textContent;

  assert.deepEqual(
    rows().filter((row) => row.startsWith("Copy link to ")),
    [
      "Copy link to worker",
      "Copy link to agent · Expire old invites",
      `Copy link to task · ${DOCUMENT_TASK.name}`,
    ],
  );
  assert.equal(chord, "⇧⌘C");
});

test("People lists the listed workspace's members as every people menu does, the reader first as You and the rest by name with their email, found by email too, each hanging their card, and a choice opens their page", async () => {
  const members = [
    {
      userId: "user-maya",
      name: "Maya Chen",
      email: "maya@example.com",
      role: WORKSPACE_ROLE.ADMIN,
    },
    {
      userId: "user-dean",
      name: "Dean Stratakos",
      email: "dean@example.com",
      role: WORKSPACE_ROLE.OWNER,
    },
    {
      userId: "user-charles",
      name: "Charles Pan",
      email: "charles@example.com",
      role: WORKSPACE_ROLE.MEMBER,
    },
  ];

  membersAnswer(members);
  const opened: string[] = [];
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));

  const sent = openPalette(
    tasksControl({
      me: "user-dean",
      workspace: { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null },
      onOpenPerson: (userId) => opened.push(userId),
    }),
    undefined,
    undefined,
    undefined,
  );

  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
  chooseFilter("People");

  assert.deepEqual(rows(), [
    "Dean Stratakos · You",
    "Charles Pan · charles@example.com",
    "Maya Chen · maya@example.com",
  ]);
  type("charles@");
  assert.deepEqual(rows(), ["Charles Pan · charles@example.com"]);
  const row = document.querySelector<HTMLElement>('[role="option"]');
  assert.ok(row, "Charles is listed");
  restOn(row);
  const card = document.querySelector('.ui-tooltip-card [data-actor-card="person"]');
  assert.equal(card?.querySelector(".ui-hover-card-name")?.textContent, "Charles Pan");
  act(() => row.click());
  assert.deepEqual(opened, ["user-charles"]);
  // A routed place standing, Settings or Admin, is left for the page.
  assert.deepEqual(sent.tabs, [PANEL_TAB.TASKS]);
});

/** What the list says where no row stands: its notice, or "No results match". */
function emptyLine(): string | undefined {
  return (
    document.querySelector(".ui-note-line, [cmdk-list] [role=alert]")?.textContent ?? undefined
  );
}

/** Lets every promise settled so far run its continuations. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

/** A window whose workspace's people the host holds as `members` once held, every other act refused. */
function membersAnswer(members: readonly WorkspaceMember[]): void {
  fakeAppBridge({});
  fakeActPort({});
  handMembers(() => ({ rows: { members } }));
}

const ACME = { id: "workspace-acme", name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

test("under All, a query nothing else matches says the repository's files are still being read rather than that nothing matches, and the files found follow", async () => {
  let answer: (listed: TasksTreeAnswer) => void = () => undefined;

  const tasks = tasksControl({
    activeTaskId: "plan-1",
    tasks: [
      {
        id: "plan-1",
        workspaceId: "workspace-personal",
        name: "Teammate invitations",
        createdAt: 1,
        updatedAt: 2,
        repository: "acme/relay",
      },
    ],
  });

  handState({}, { [LIVE_READ.AUTOMATIONS]: { [ACME.id]: { rows: [] } } });
  fakeActPort({});
  handMembers(() => ({ rows: { members: [] } }));
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  openPalette(
    { ...tasks, workspace: ACME },
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
    DESKTOP_CAPABILITIES,
    PANEL_TAB.TASKS,
  );
  await settle();
  type("zqx");
  await settle();

  assert.deepEqual(rows(), []);
  // Note that the Inbox's search of the service is out until typing pauses and it lands, which says the Inbox is read first.
  await vi.waitFor(() => assert.equal(emptyLine(), "Reading the repository's files"));
  assert.equal(document.querySelector(".ui-note-line")?.getAttribute("role"), "status");

  await act(async () =>
    answer({
      folder: {
        path: "",
        repository: "acme/relay",
        branch: "main",
        entries: [{ name: "src/zqx.ts", kind: TASK_TREE_ENTRY.FILE }],
        truncated: false,
      },
    }),
  );
  await vi.waitFor(() => assert.deepEqual(rows(), ["zqx.ts · src"]));

  type("nothing-at-all");
  assert.equal(
    emptyLine(),
    "Reading your inbox",
    "the service is still asked what the Inbox holds not",
  );
  await vi.waitFor(() =>
    assert.equal(emptyLine(), "No results match", "once every source answered, it says so"),
  );
});

test("Files says a failed read with a Retry that reads the repository's files again", async () => {
  const answers: Array<(listed: TasksTreeAnswer) => void> = [];
  const failures: Array<(cause: Error) => void> = [];

  const tasks = tasksControl({
    activeTaskId: "plan-1",
    tasks: [
      {
        id: "plan-1",
        workspaceId: "workspace-personal",
        name: "Teammate invitations",
        createdAt: 1,
        updatedAt: 2,
        repository: "acme/relay",
      },
    ],
  });

  handState({}, { [LIVE_READ.AUTOMATIONS]: { [ACME.id]: { rows: [] } } });
  fakeActPort({});
  handMembers(() => ({ rows: { members: [] } }));
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  openPalette(
    { ...tasks, workspace: ACME },
    () =>
      new Promise((resolve, reject) => {
        answers.push(resolve);
        failures.push(reject);
      }),
    DESKTOP_CAPABILITIES,
    PANEL_TAB.TASKS,
  );
  await settle();
  chooseFilter("Files");
  await settle();
  await vi.waitFor(() => assert.equal(failures.length, 1));
  await act(async () => failures[0]?.(new Error("the host went away")));
  await vi.waitFor(() => assert.match(emptyLine() ?? "", /The files could not be read\./u));

  const retry = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === "Retry",
  );

  assert.ok(retry, "Retry is offered");
  act(() => retry.click());
  await vi.waitFor(() => assert.equal(emptyLine(), "Reading the repository's files"));
  await vi.waitFor(() => assert.equal(answers.length, 2));
  await act(async () =>
    answers[1]?.({
      folder: {
        path: "",
        repository: "acme/relay",
        branch: "main",
        entries: [{ name: "src/relay.ts", kind: TASK_TREE_ENTRY.FILE }],
        truncated: false,
      },
    }),
  );
  await vi.waitFor(() => assert.deepEqual(rows(), ["relay.ts · src"]));
});

test("People says the members are being read until they answer, and a refused read says so with a Retry that reads them again", async () => {
  const member = {
    userId: "user-charles",
    name: "Charles Pan",
    email: "charles@example.com",
    role: WORKSPACE_ROLE.MEMBER,
  };

  fakeAppBridge({});
  const reads = handHostReads({});
  fakeActPort({
    // Note that Try again stands the read unread until the host reads it again, as the host does.
    [ACT_KIND.WORKSPACE_MEMBERS_RETRY]: ({ workspaceId }) => {
      reads.deliverMembers({ [workspaceId]: {} });

      return Promise.resolve();
    },
  });
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  openPalette(tasksControl({ me: "user-dean", workspace: ACME }), undefined, undefined, undefined);
  chooseFilter("People");
  await settle();
  assert.equal(emptyLine(), "Reading the workspace's members");

  await act(async () => reads.deliverMembers({ [ACME.id]: { failed: true } }));
  await settle();
  await vi.waitFor(() =>
    assert.match(
      document.querySelector("[cmdk-list] [role=alert]")?.textContent ?? "",
      /The workspace's members could not be read\./u,
    ),
  );
  assert.doesNotMatch(document.body.textContent ?? "", /No results match/u);

  const retry = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === "Retry",
  );

  assert.ok(retry, "Retry is offered");
  act(() => retry.click());
  await settle();
  await vi.waitFor(() => assert.equal(emptyLine(), "Reading the workspace's members"));
  await act(async () => reads.deliverMembers({ [ACME.id]: { rows: { members: [member] } } }));
  await settle();
  await vi.waitFor(() => assert.deepEqual(rows(), ["Charles Pan · charles@example.com"]));
});

test("Tasks, and Agents, which the task list carries, say the account's tasks are being read before the list first answers", () => {
  membersAnswer([]);
  openPalette(tasksControl({ workspace: ACME, listRead: false }));

  for (const filter of ["Tasks", "Agents"]) {
    chooseFilter(filter);
    assert.equal(emptyLine(), "Reading your tasks", filter);
    assert.doesNotMatch(document.body.textContent ?? "", /No results match/u);
  }
});

test("Tasks says a refused list with a Retry that reads it again", () => {
  const retried: number[] = [];
  membersAnswer([]);
  openPalette(
    tasksControl({
      workspace: ACME,
      listRead: false,
      listFailed: true,
      onRetryList: () => retried.push(1),
    }),
  );
  chooseFilter("Tasks");
  const alert = document.querySelector("[cmdk-list] [role=alert]");
  assert.match(alert?.textContent ?? "", /Your tasks could not be read\./u);

  const retry = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === "Retry",
  );

  act(() => retry?.click());
  assert.deepEqual(retried, [1]);
});

/** Draws the task on screen pinned or not, as main draws a pin it was asked; `PinnableTask` sets it as it stands. */
let drawPin: (pinned: boolean) => void = () => undefined;

/** The task on screen, listed in the sidebar beside the palette, its pin landing where the row menu's would. */
function PinnableTask(): React.JSX.Element {
  const [listed, setListed] = useState<Task>(DOCUMENT_TASK);
  drawPin = (pinned) => setListed(pinned ? { ...DOCUMENT_TASK, pinnedAt: 5 } : DOCUMENT_TASK);

  const tasks = tasksControl({
    tasks: [listed],
    region: { kind: TASK_REGION.READY, task: listed },
    activeTaskId: listed.id,
  });

  return createElement(
    Fragment,
    null,
    createElement(Looker, { looked: listed }),
    drawnSidebar(sidebarProps(tasks)),
    createElement(WindowPalette, {
      available: true,
      tab: PANEL_TAB.TASKS,
      onTabChange: () => undefined,
      tasks: tasks,
      settings: {
        rows: {
          settings: settingsView(),
          accountDrawn: true,
          capabilities: DESKTOP_CAPABILITIES,
        },
        capabilities: DESKTOP_CAPABILITIES,
        onViewChange: () => undefined,
      },
    }),
  );
}

/** The names the sidebar's Pinned section lists, none while it stands nowhere. */
function pinnedNames(): (string | null)[] {
  const section = document.querySelector('nav[aria-label="Pinned"]');

  return [...(section?.querySelectorAll(".ui-list-row-title") ?? [])].map(
    (name) => name.firstChild?.textContent ?? null,
  );
}

/** The rows ⌘K lists for "pin", the palette opened afresh. */
function pinRows(): string[] {
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });
  type("pin");

  return rows().filter((row) => /^(Pin|Unpin) task$/u.test(row));
}

test("with a task open, ⌘K offers Pin task, which pins it under Pinned and turns to Unpin task", async () => {
  // A pin leaves on the act port, and main draws it.
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_PIN]: ({ taskId, pinned }) => {
      assert.equal(taskId, DOCUMENT_TASK.id);
      drawPin(pinned);

      return Promise.resolve(true);
    },
  });
  // The sidebar asks whether motion is reduced, which jsdom cannot answer.
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      withExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS), createElement(PinnableTask)),
    ),
  );

  assert.deepEqual(pinRows(), ["Pin task"]);
  press("Pin task");
  await act(async () => undefined);
  assert.deepEqual(pinnedNames(), [DOCUMENT_TASK.name]);
  assert.deepEqual(pinRows(), ["Unpin task"]);
  press("Unpin task");
  await act(async () => undefined);
  assert.deepEqual(pinnedNames(), []);
  assert.deepEqual(pinRows(), ["Pin task"]);
});

/** The palette over the task given, on the test's Query client holding the window's state as handed, under a window's router standing at `at`, `/app` unless said, an Inbox item there standing where `held` says, whose path it answers. */
async function paletteUnderState(
  tasks: TasksControl,
  at = "/app",
  held?: InboxChoice,
): Promise<() => string> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const router = windowRouter(createMemoryHistory({ initialEntries: [at] }));
  act(() =>
    root.render(
      withExperiments(
        experimentsOn(EXPERIMENT.DESCRIPTIONS),
        router.provide(
          createElement(
            Fragment,
            null,
            held === undefined ? null : holdingInboxChoice(held),
            createElement(LinkedPalette, {
              available: true,
              tab: PANEL_TAB.TASKS,
              onTabChange: () => undefined,
              tasks,
              settings: {
                rows: {
                  settings: settingsView(),
                  accountDrawn: true,
                  capabilities: DESKTOP_CAPABILITIES,
                },
                capabilities: DESKTOP_CAPABILITIES,
                onViewChange: () => undefined,
              },
            }),
          ),
        ),
      ),
    ),
  );
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });

  return () => router.history.location.pathname;
}

test('with a task open, ⌘K\'s "This task" lists its pages and a terminal for each agent, as the side panel\'s "+" offers them, and each opens as the "+" opens it', async () => {
  const agent = {
    id: "agent-7",
    taskId: DOCUMENT_TASK.id,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Invoice export",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };

  const chosen: unknown[] = [];
  const base = tasksControl();

  const tasks = tasksControl({
    activeTaskId: DOCUMENT_TASK.id,
    tasks: [
      {
        id: DOCUMENT_TASK.id,
        workspaceId: DOCUMENT_TASK.workspaceId,
        name: DOCUMENT_TASK.name,
        createdAt: 1,
        updatedAt: 2,
        repository: null,
      },
    ],
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    pages: [{ id: "page-1", title: "Invite funnel", version: 1, at: 1 }],
    sidePanel: { ...base.sidePanel, onChoose: (tab) => chosen.push(tab) },
    agents: taskAgentsOf(agentsControl({ agents: [agent], agentIds: [agent.id] })),
  });

  handCapabilities(DESKTOP_CAPABILITIES);
  await paletteUnderState(tasks);
  chooseFilter("This task");
  const listed = rows();
  assert.ok(listed.includes(`Invite funnel · ${DOCUMENT_TASK.name}`), "the page is listed");
  assert.ok(
    listed.includes(`Invoice export · Cloud Terminal · ${DOCUMENT_TASK.name}`),
    "the agent's terminal is listed",
  );

  press(`Invite funnel · ${DOCUMENT_TASK.name}`);
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K opens again");
  });
  chooseFilter("This task");
  press(`Invoice export · Cloud Terminal · ${DOCUMENT_TASK.name}`);
  const [page, terminal] = chosen;
  assert.deepEqual(page, pageTab("page-1"));
  assert.ok(terminal instanceof Object && "terminal" in terminal && "title" in terminal);
  assert.deepEqual([terminal.terminal, terminal.title], [agent.id, "Cloud 1"]);
});

test('over an Inbox item of the open task, ⌘K\'s "This task" lists the pages the Inbox\'s panel read, as that panel\'s "+" offers them', async () => {
  const base = tasksControl();

  const tasks = tasksControl({
    activeTaskId: DOCUMENT_TASK.id,
    tasks: [
      {
        id: DOCUMENT_TASK.id,
        workspaceId: DOCUMENT_TASK.workspaceId,
        name: DOCUMENT_TASK.name,
        createdAt: 1,
        updatedAt: 2,
        repository: null,
      },
    ],
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    pages: [],
    inboxView: {
      ...base.inboxView,
      pages: [{ id: "page-2", title: "Review notes", version: 1, at: 1 }],
    },
  });

  await paletteUnderState(tasks, "/acme/inbox/item-1", {
    taskId: DOCUMENT_TASK.id,
    itemId: "item-1",
  });
  chooseFilter("This task");
  const listed = rows();
  assert.ok(listed.includes(`Review notes · ${DOCUMENT_TASK.name}`), "the Inbox's page is listed");
});

test("with a task on screen, ⌘K offers its Version history, Cancel task, and Change repository, each running on it what its ⋯ item runs", async () => {
  const task = { ...DOCUMENT_TASK, repository: "acme/relay" };
  const ran: string[] = [];
  // Cancel task leaves on the act port as the task's status, which the service keeps.
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_SET_STANDING]: ({ taskId, status }) => {
      ran.push(`settle:${taskId}:${String(status)}`);

      return Promise.resolve(true);
    },
  });

  const tasks = tasksControl({
    tasks: [task],
    region: { kind: TASK_REGION.READY, task },
    activeTaskId: task.id,
    onOpenHistory: (taskId) => ran.push(`history:${taskId}`),
    onChangeRepository: (taskId) => ran.push(`repository:${taskId}`),
  });

  handState(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      withExperiments(
        experimentsOn(EXPERIMENT.DESCRIPTIONS),
        createElement(
          Fragment,
          null,
          createElement(Looker, { looked: task }),
          createElement(WindowPalette, {
            available: true,
            tab: PANEL_TAB.TASKS,
            onTabChange: () => undefined,
            tasks,
            settings: {
              rows: {
                settings: settingsView(),
                accountDrawn: true,
                capabilities: DESKTOP_CAPABILITIES,
              },
              capabilities: DESKTOP_CAPABILITIES,
              onViewChange: () => undefined,
            },
          }),
        ),
      ),
    ),
  );
  // The document arrives a few microtasks after the window first draws.
  await settle();

  for (const command of ["Version history", "Cancel task", "Change repository"]) {
    act(() => {
      assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K opens");
    });
    chooseFilter("Commands");
    press(command);
    await settle();
  }

  assert.deepEqual(ran, [
    `history:${task.id}`,
    `settle:${task.id}:canceled`,
    `repository:${task.id}`,
  ]);
});

/** The open task's page in `room`, its panel on the plan, beside the palette, the plan looked at as the window's shell looks at it. */
function paletteBesideTask(room: ShellRoom): HTMLElement {
  const base = tasksControl();

  const tasks = tasksControl({
    page: TASKS_PAGE.TASK,
    activeTaskId: DOCUMENT_TASK.id,
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
    sidePanel: {
      ...base.sidePanel,
      open: true,
      fullScreen: room === SHELL_ROOM.NARROW,
      fullScreenOnly: room === SHELL_ROOM.NARROW,
      tabs: [SIDE_PANEL_TAB.DESCRIPTION],
      strip: [SIDE_PANEL_TAB.DESCRIPTION],
      tab: SIDE_PANEL_TAB.DESCRIPTION,
    },
  });

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withExperiments(
        experimentsOn(EXPERIMENT.DESCRIPTIONS),
        createElement(
          ShellRoomContext.Provider,
          { value: room },
          createElement(Looker, { looked: DOCUMENT_TASK }),
          windowRouter().provide(
            createElement(DesktopTasks, {
              looks: NO_LOOKS,
              room,
              away: { label: "Tasks", onPress: () => undefined },
              tasks,
            }),
          ),
          createElement(WindowPalette, {
            available: true,
            tab: PANEL_TAB.TASKS,
            onTabChange: () => undefined,
            tasks,
            settings: {
              rows: {
                settings: settingsView(),
                accountDrawn: true,
                capabilities: DESKTOP_CAPABILITIES,
              },
              capabilities: DESKTOP_CAPABILITIES,
              onViewChange: () => undefined,
            },
          }),
        ),
      ),
    ),
  );
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K opens");
  });
  chooseFilter("Commands");
  press("Rename task");

  return host;
}

test("on a wide window ⌘K's Rename task opens the task's name in the title bar's field", () => {
  const host = paletteBesideTask(SHELL_ROOM.WIDE);

  const field = host.querySelector('.ui-toolbar-title-edit input[aria-label="Task name"]');
  assert.ok(field, "the title bar's name is its field");
  assert.ok(document.activeElement === field, "the caret is in the title bar's field");
});

test("on a phone ⌘K's Rename task opens the task's name in the head's field", () => {
  const host = paletteBesideTask(SHELL_ROOM.NARROW);

  const field = host.querySelector('.task-head input[aria-label="Task name"]');
  assert.ok(field, "the head's title is the name's field");
  assert.ok(document.activeElement === field, "the caret is in the head's field");
});

/** The words at the end of the row listed as exactly `listed`, as a reader hears them; empty where it draws none. */
function endWordsOf(listed: string): string {
  const row = document.querySelectorAll('[role="option"]')[rows().indexOf(listed)];
  assert.ok(row, `${listed} is listed`);
  const end = row.querySelector(".ui-combobox-option-hint");

  return end === null ? "" : heard(end).trim();
}

test("⌘K's \"This task\" offers the task's Inbox while an item waits on it and its agents are unread, counting the threads that wait", async () => {
  const waiting = (id: string) => ({
    id,
    agentId: "agent-1",
    title: id,
    postedAt: 1,
  });

  const tasks = tasksControl({
    activeTaskId: DOCUMENT_TASK.id,
    tasks: [
      {
        id: DOCUMENT_TASK.id,
        workspaceId: DOCUMENT_TASK.workspaceId,
        name: DOCUMENT_TASK.name,
        createdAt: 1,
        updatedAt: 2,
        repository: null,
      },
    ],
    region: { kind: TASK_REGION.READY, task: DOCUMENT_TASK },
  });

  await paletteUnderState(tasks);
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS), {
    inbox: {
      ...stateWith({}, {}).inbox,
      waiting: [{ taskId: DOCUMENT_TASK.id, items: [waiting("first"), waiting("second")] }],
    },
  });
  chooseFilter("This task");
  const listed = `Inbox · ${DOCUMENT_TASK.name}`;
  assert.ok(rows().includes(listed), "a waiting item holds the Inbox");
  assert.equal(endWordsOf(listed), "2 need you");
});

test("with no task open, ⌘K draws no This task filter, which would list nothing, and no Issues filter, with every experiment on, since Vespin keeps no issues of its own", async () => {
  handState(experimentsOn(...Object.values(EXPERIMENT)));
  await paletteUnderState(tasksControl({ workspace: ACME }));
  await settle();

  assert.deepEqual(
    filterOptions().map((option) => option.textContent),
    ["All", "Tasks", "Agents", "Inbox", "People", "Automations", "Files", "Commands", "Settings"],
  );
});

test("⌘K's Automations lists the workspace's automations by name and what fires them, found by their task's name too, and one chosen opens its page", async () => {
  const automation = {
    id: "3f0e6f5c-7d1a-4f6e-9a55-000000000002",
    taskId: "7e4f0a9b-0000-4000-8000-0000000000c3",
    taskName: "Billing usage alerts",
    workspaceId: ACME.id,
    name: "Deploy notes",
    enabled: true,
    pausedReason: null,
    trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Write the deploy notes." },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: null,
    lastRun: null,
    createdAt: 1,
  } as const;

  fakeActPort({});
  handState({}, { [LIVE_READ.AUTOMATIONS]: { [ACME.id]: { rows: [automation] } } });
  const windowPath = await paletteUnderState(tasksControl({ workspace: ACME }));
  await settle();
  chooseFilter("Automations");
  await settle();

  assert.deepEqual(rows(), ["Deploy notes · When its webhook is called · Billing usage alerts"]);
  type("billing");
  await settle();
  press("Deploy notes · When its webhook is called · Billing usage alerts");
  await settle();
  assert.equal(windowPath(), `/${ACME.id}/automation/${automation.id}`);
});

/** The agent asking the Inbox's questions below, as its task's list sums it up. */
const ASKER = {
  id: "5b0e1d2c-0000-4000-8000-0000000000a1",
  title: "Rotate secrets",
  model: "anthropic/claude-opus-4.5",
  effort: "high",
  status: AGENT_STATUS.RUNNING,
} as const;

/** A task holding Inbox items, its agent summed up so each item's tile names it. */
/** The listed workspace the Inbox's task is in. */
const ROTATION_HOME = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
} as const;

const ROTATION: TaskSummary = {
  id: "7e4f0a9b-0000-4000-8000-0000000000b2",
  workspaceId: "workspace-personal",
  name: "Billing usage alerts",
  createdAt: 1,
  updatedAt: 2,
  repository: "acme/relay",
  agents: { total: 1, working: 1, pullRequestTotal: 0 },
};

/** An open item of the agent's, its thread one message of the agent's words. */
function askedItem(id: string, title: string, said: string, updatedAt: number): InboxItem {
  return {
    id,
    agentId: ASKER.id,
    key: id.slice(-4),
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: `${id.slice(0, -4)}ffff`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: said,
        createdAt: updatedAt,
      },
    ],
    postedAt: updatedAt,
    updatedAt,
  };
}

const ROTATE = askedItem(
  "a1b2c3d4-0000-4000-8000-000000000011",
  "Which webhook secret should rotate?",
  "Rotate the Stripe signing secret today.",
  3_000,
);

/** An item settled after the open one was asked, so it is the newer of the two. */
const PREVIEWS: InboxItem = {
  ...askedItem(
    "a1b2c3d4-0000-4000-8000-000000000012",
    "Use acme.dev for previews?",
    "Previews would move off the vercel.app domain.",
    9_000,
  ),
  status: INBOX_STATUS.ANSWERED,
  settledAt: 9_000,
};

/** A Manager of the listed workspace, an agent on no task, as the list followed live holds it. */
const RELEASE_MANAGER = listedAgent(
  {
    id: "5b0e1d2c-0000-4000-8000-0000000000a2",
    taskId: null,
    title: "Release manager",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    status: AGENT_STATUS.RUNNING,
    createdAt: 1,
    turnId: null,
  },
  { workspaceId: ROTATION_HOME.id },
);

/** A Manager's open thread, on no task. */
const CUT_RELEASE: InboxItem = {
  ...askedItem(
    "a1b2c3d4-0000-4000-8000-000000000013",
    "Cut the release tonight?",
    "Everything on main is green.",
    6_000,
  ),
  agentId: RELEASE_MANAGER.id,
};

/** The task's items as the feed holds them, with the Manager's where given, or why it holds none. */
type FedInbox =
  | { readonly items: readonly InboxItem[]; readonly managers?: readonly InboxItem[] }
  | { readonly failure: string };

/** The account's feed holding the items given on the listed workspace's task and the Manager's, or refused. */
function fedOf(inbox: FedInbox): AppHostRead<AppInboxItems> {
  if ("failure" in inbox) return { failed: true };

  return {
    rows: {
      [INBOX_SCOPE_KIND.TASK]: { [ROTATION.id]: inbox.items },
      ...(inbox.managers === undefined
        ? undefined
        : { agents: { [RELEASE_MANAGER.id]: inbox.managers } }),
    },
  };
}

/** The palette over a window whose listed workspace's task holds the items the account's feed holds as `inbox` says, main's word of it last changed at `changed`; how the feed moves, and where the window stands, which an Inbox item it opens takes it. */
function paletteOverInbox(inbox: FedInbox, changed = 9_000) {
  const held = {
    ...stateWith({}, {}).inbox,
    tasks: [{ taskId: ROTATION.id, items: 2, updatedAt: changed }],
  };

  const { deliverItems: deliver } = handHostReads({ items: fedOf(inbox), inbox: held });
  // Note that the list followed live holds the Manager, which names its threads.
  listed = standingTaskList({ tasks: [ROTATION], taskAgents: [RELEASE_MANAGER] });
  const tasks = tasksControl({ tasks: [ROTATION], workspace: ROTATION_HOME });
  writeExperiments({}, { inbox: held });
  openPalette(tasks, undefined, DESKTOP_CAPABILITIES, PANEL_TAB.TASKS);
  const window = windows.at(-1);
  assert.ok(window, "the palette stands under a window's router");

  return {
    deliver: (next: FedInbox) => deliver(fedOf(next)),
    at: () => window.history.location.pathname,
  };
}

test("the Inbox searched lists what needs you first, each item beside its task, a Manager's beside its Manager", async () => {
  paletteOverInbox({ items: [PREVIEWS, ROTATE], managers: [CUT_RELEASE] });
  chooseFilter("Inbox");
  await settle();

  await vi.waitFor(() =>
    assert.deepEqual(rows(), [
      "Cut the release tonight? · Release manager",
      "Which webhook secret should rotate? · Billing usage alerts",
      "Use acme.dev for previews? · Billing usage alerts",
    ]),
  );
});

test("an Inbox item is the Inbox's own row: the marks of its Inbox row and its time at its end, and its card hung beside it", async () => {
  paletteOverInbox({ items: [PREVIEWS, ROTATE] });
  chooseFilter("Inbox");
  await settle();

  await vi.waitFor(() =>
    assert.ok(document.querySelector('[role="option"]'), "the item that needs you is listed"),
  );
  const [needs, answered] = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  assert.ok(needs, "the item that needs you is listed");
  assert.match(
    needs.querySelector(".ui-combobox-option-hint")?.textContent ?? "",
    /Needs you/u,
    "it needs you",
  );
  assert.ok(needs.querySelector(".ui-combobox-option-hint time"), "its time stands at its end");
  assert.doesNotMatch(answered?.textContent ?? "", /Needs you/u, "an answered item needs no one");

  restOn(needs);
  const card = document.querySelector(".ui-tooltip-card [data-inbox-item-card]");
  assert.equal(
    card?.querySelector(".ui-hover-card-name")?.textContent,
    "Which webhook secret should rotate?",
  );
});

test("an Inbox item is found under All by words its thread says, which its row says beside its task", async () => {
  paletteOverInbox({ items: [PREVIEWS, ROTATE] });

  type("signing");
  await settle();

  await vi.waitFor(() =>
    assert.deepEqual(rows(), [
      "Which webhook secret should rotate? · Billing usage alerts · Rotate the Stripe signing secret today.",
    ]),
  );
});

test("choosing an Inbox item opens it in the Inbox, as a notification's would", async () => {
  const { at } = paletteOverInbox({ items: [PREVIEWS, ROTATE] });
  chooseFilter("Inbox");
  await settle();

  await vi.waitFor(() =>
    assert.ok(rows().includes("Use acme.dev for previews? · Billing usage alerts")),
  );
  press("Use acme.dev for previews? · Billing usage alerts");

  assert.equal(at(), `/${ROTATION_HOME.slug}/inbox/${PREVIEWS.id}`);
  assert.equal(paletteShown(), false, "the palette closed");
});

test("an Inbox that could not be read says so, rather than that nothing matches", async () => {
  paletteOverInbox({ failure: AGENT_CALL_FAILURE.UNANSWERED });
  chooseFilter("Inbox");
  await settle();

  await vi.waitFor(() =>
    assert.equal(emptyLine()?.startsWith("Your inbox could not be read."), true),
  );
});

test("a query its title half answers says the thread's words that answer the rest, never the title again", async () => {
  paletteOverInbox({ items: [PREVIEWS, ROTATE] });
  chooseFilter("Inbox");

  type("rotate stripe");
  await settle();

  await vi.waitFor(() =>
    assert.deepEqual(rows(), [
      "Which webhook secret should rotate? · Billing usage alerts · Rotate the Stripe signing secret today.",
    ]),
  );
});

test("an Inbox item is found by a form's field and the value it was answered with", async () => {
  const PORT: InboxItem = {
    ...askedItem(
      "a1b2c3d4-0000-4000-8000-000000000013",
      "Which mail server?",
      "Fill in the relay.",
      4_000,
    ),
    status: INBOX_STATUS.ANSWERED,
    thread: [
      {
        id: "a1b2c3d4-0000-4000-8000-00000000ff13",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Fill in the relay.",
        ask: {
          type: INBOX_ASK.ANSWER,
          fields: [{ label: "SMTP port", type: INBOX_FIELD.NUMBER }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
        createdAt: 4_000,
      },
      {
        id: "a1b2c3d4-0000-4000-8000-00000000fe13",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "",
        answers: {
          ask: "a1b2c3d4-0000-4000-8000-00000000ff13",
          reply: INBOX_REPLY.SUBMITTED,
          values: [{ label: "SMTP port", value: 587 }],
        },
        createdAt: 4_000,
      },
    ],
    settledAt: 4_000,
  };

  paletteOverInbox({ items: [PORT] });
  chooseFilter("Inbox");

  type("587");
  await settle();
  await vi.waitFor(() =>
    assert.deepEqual(rows(), ["Which mail server? · Billing usage alerts · 587"]),
  );
  type("smtp");
  assert.deepEqual(rows(), ["Which mail server? · Billing usage alerts · SMTP port"]);
});

test("while main says a task's inbox changed later than the feed holds it, a query it does not answer says the inbox is still being read", async () => {
  const { deliver } = paletteOverInbox({ items: [PREVIEWS] }, 12_000);
  chooseFilter("Inbox");

  type("webhook");
  await settle();
  assert.equal(emptyLine(), "Reading your inbox");

  const fresh = { ...ROTATE, updatedAt: 12_000 };
  act(() => deliver({ items: [PREVIEWS, fresh] }));
  await settle();
  await vi.waitFor(() =>
    assert.deepEqual(rows(), ["Which webhook secret should rotate? · Billing usage alerts"]),
  );
});

test("an Inbox that could not be read says so in the Inbox's own group, beside the rows other groups matched, and its Retry reads it again", async () => {
  paletteOverInbox({ failure: AGENT_CALL_FAILURE.UNANSWERED });

  type("billing");
  await settle();

  assert.ok(
    rows().includes("Billing usage alerts · relay"),
    "the task the Tasks group matched is listed",
  );

  const notice = await vi.waitFor(() => {
    const alert = document.querySelector("[cmdk-list] [role=alert]");
    assert.equal(alert?.textContent?.startsWith("Your inbox could not be read."), true);

    return alert;
  });

  const group = notice?.closest("[cmdk-group]");
  assert.equal(group?.querySelector("[cmdk-group-heading]")?.textContent, "Inbox");
  assert.ok(
    [...document.querySelectorAll("[cmdk-group-heading]")].some(
      (each) => each.textContent === "Tasks",
    ),
    "the other matches keep their own group",
  );
  assert.ok(
    [...(notice?.querySelectorAll("button") ?? [])].some((each) => each.textContent === "Retry"),
    "the failed source offers Retry",
  );
});

test("a key pressed in the search field is timed under ⌘K's own keystroke span, how long it waited and nothing of the key", () => {
  const spans: PanelSpan[] = [];
  const uninstall = installPanelSpanRecorder((span) => spans.push(span));
  reportEventTiming();
  openPalette();

  keyPressed(field(), { startTime: 800, processingStart: 804, processingEnd: 950, duration: 184 });
  uninstall();
  vi.unstubAllGlobals();

  assert.deepEqual(
    spans.map((span) => ({
      name: span.name,
      waited: span.endedAt - span.startedAt,
      measured: span.attributes(),
    })),
    [
      {
        name: PANEL_SPAN.KEYSTROKE_COMMAND_PALETTE,
        waited: 184,
        measured: { "keystroke.input_delay_ms": 4, "keystroke.processing_ms": 146 },
      },
    ],
  );
});

test("with a task open and nothing typed, ⌘K lists the task's commands first, then Go to, then the window's own", async () => {
  // The bridge is handed first, since each tree's subscription reads the bridge standing as it mounts.
  handState(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  const places = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(places);
  act(() => places.render(withQueryClient(createElement(OffersPlaces))));
  paletteOverTask()(DOCUMENT_TASK);
  // The document arrives a few microtasks after the window first draws.
  await settle();
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.COMMAND_PALETTE), "⌘K is offered");
  });
  chooseFilter("Commands");

  const listed = rows();

  const task = [
    `Copy link to task · ${DOCUMENT_TASK.name}`,
    "Mark as unread",
    "Pin task",
    "Version history",
  ];

  assert.deepEqual(listed.slice(0, task.length), task);
  const goTo = listed.findIndex((row) => row.startsWith("Go to "));
  const window = listed.indexOf("Show my tasks");
  assert.ok(goTo >= task.length, "the task's commands come before Go to");
  assert.ok(goTo < window, "Go to comes before the window's own commands");
  assert.ok(
    listed.slice(goTo, window).every((row) => row.startsWith("Go to ")),
    "the places stand together",
  );
});

test("with files open and nothing typed, Files lists them first, in the strip's order, a tab moved there included, the rest of the repository after", async () => {
  const other = "src/invites/accept.ts";
  const opened = "src/members/invite.ts";
  const moved = "src/members/remove.ts";
  const base = tasksControl();

  const tasks = tasksControl({
    activeTaskId: "plan-1",
    tasks: [
      {
        id: "plan-1",
        workspaceId: "workspace-personal",
        name: "Teammate invitations",
        createdAt: 1,
        updatedAt: 2,
        repository: "acme/relay",
      },
    ],
    sidePanel: {
      ...base.sidePanel,
      files: [
        { path: opened, range: undefined, opened: 1, browsedOn: "plan-1" },
        { path: moved, range: undefined, opened: 2, browsedOn: "plan-1" },
      ],
      // The later tab was moved before the earlier one in the strip, which leaves the files held as they were.
      order: [fileTab(moved), fileTab(opened)],
    },
  });

  const tree = ["README.md", "package.json", "src/index.ts", other, opened, moved];
  openPalette(tasks, () =>
    Promise.resolve({
      folder: {
        path: "",
        repository: "acme/relay",
        branch: "main",
        entries: tree.map((name) => ({ name, kind: TASK_TREE_ENTRY.FILE })),
        truncated: false,
      },
    }),
  );
  chooseFilter("Files");

  await vi.waitFor(() =>
    assert.deepEqual(rows(), [
      "remove.ts · src/members",
      "invite.ts · src/members",
      "README.md",
      "package.json",
      "index.ts · src",
      "accept.ts · src/invites",
    ]),
  );
});
