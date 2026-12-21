// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { WORK_SECTION } from "@repo/features/sidebar-work-model";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { drawAppWindow, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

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

const RELEASE: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  startedBy: { userId: "user-reader", name: "Dana Reyes" },
};

const SUPPORT: ListedAgent = {
  ...RELEASE,
  id: "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c",
  title: "Support manager",
};

function coderOf(manager: ListedAgent, id: string, title: string): ListedAgent {
  const { kind: _kind, ...standing } = RELEASE;

  return { ...standing, id, title, startedByAgentId: manager.id };
}

const CODERS = [
  coderOf(RELEASE, "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d", "Cut the tag"),
  coderOf(SUPPORT, "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e", "Answer the ticket"),
];

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: [],
  taskAgents: [RELEASE, SUPPORT, ...CODERS],
};

const OPENED_MANAGERS = "app.sidebarOpenedManagers";

const WAITING = WORK_SECTION.WAITING;

const ELSEWHERE = "9c0d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f";

const FOLD_OF = {
  RELEASE: "Agents of Release manager",
  SUPPORT: "Agents of Support manager",
} as const;

beforeAll(() => prefetchAgentPlaces());

beforeEach(() => {
  installScrollIntoView();
  localStorage.clear();
  localStorage.setItem(OPENED_MANAGERS, JSON.stringify([WAITING]));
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
  localStorage.clear();
  vi.restoreAllMocks();
});

async function drawSidebar(
  tasks: ListedTasksView = LISTED,
  at = `/${ACME.slug}/agent/${RELEASE.id}`,
): Promise<HTMLElement> {
  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }),
  });
  handState({}, { tasks });
  const visit = await drawAppWindow();
  await visit(at);
  const sidebar = document.querySelector<HTMLElement>(".desktop-sidebar .sidebar-section-body");

  if (sidebar === null) throw new Error("No sidebar is drawn.");

  return sidebar;
}

function groupNamed(name: string): HTMLElement {
  const group = document.querySelector<HTMLElement>(`nav[aria-label="${name}"]`);

  if (group === null) throw new Error(`No ${name} group is drawn.`);

  return group;
}

function foldOf(within: HTMLElement, label: string): HTMLElement {
  const fold = within.querySelector<HTMLElement>(`button[aria-label="${label}"]`);

  if (fold === null) throw new Error(`No fold named ${label}.`);

  return fold;
}

function opened(within: HTMLElement): Record<string, string | null> {
  return Object.fromEntries(
    Object.values(FOLD_OF).map((label) => [
      label,
      foldOf(within, label).getAttribute("aria-expanded"),
    ]),
  );
}

async function click(target: HTMLElement, held: MouseEventInit = {}): Promise<void> {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...held }));
  });
  await settleWindow();
}

function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (each) => each.textContent?.trim() === label,
  );

  if (item === undefined) throw new Error(`No menu item ${label}.`);

  return item;
}

async function openViewOptions(managers: HTMLElement): Promise<void> {
  const trigger = managers.querySelector<HTMLElement>('button[aria-label="View options"]');

  if (trigger === null) throw new Error("No View options button.");
  await click(trigger);
}

test("an Option-click on a collapsed Manager's chevron expands every Manager, and on an expanded one collapses them all", async () => {
  const managers = await drawSidebar();

  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  await click(foldOf(managers, FOLD_OF.RELEASE), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });
  expect(managers.textContent).toContain("Answer the ticket");

  await click(foldOf(managers, FOLD_OF.SUPPORT), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  await click(foldOf(managers, FOLD_OF.SUPPORT));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "true" });
});

test("View options expands and collapses every Manager, each offered only where it would change one", async () => {
  const managers = await drawSidebar();

  await openViewOptions(managers);
  expect(menuItem("Collapse all").getAttribute("aria-disabled")).toBe("true");
  await click(menuItem("Expand all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });

  await openViewOptions(managers);
  expect(menuItem("Expand all").getAttribute("aria-disabled")).toBe("true");
  await click(menuItem("Collapse all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });
});

test("expanding and collapsing every Manager here leaves a Manager opened in another workspace open", async () => {
  localStorage.setItem(OPENED_MANAGERS, JSON.stringify([WAITING, ELSEWHERE]));
  const managers = await drawSidebar();

  await click(foldOf(managers, FOLD_OF.RELEASE), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });
  await openViewOptions(managers);
  await click(menuItem("Collapse all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  expect(JSON.parse(localStorage.getItem(OPENED_MANAGERS) ?? "[]")).toEqual([WAITING, ELSEWHERE]);
});

function buttonsOf(within: HTMLElement): readonly string[] {
  return [...within.querySelectorAll<HTMLElement>("button")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent?.trim() ?? "",
  );
}

test("with no Manager yet, the Managers group is one New Manager row that opens the new-Manager dialog", async () => {
  await drawSidebar({ ...LISTED, taskAgents: [] }, `/${ACME.slug}`);
  const managers = groupNamed("Managers");

  expect(buttonsOf(managers)).toEqual(["New Manager"]);

  const [row] = managers.querySelectorAll<HTMLElement>("button");

  if (row === undefined) throw new Error("No New Manager row.");
  await click(row);

  expect(
    [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].map(
      (dialog) => dialog.getAttribute("aria-label") ?? dialog.querySelector("h2")?.textContent,
    ),
  ).toContain("New Manager");
});

test("once a Manager exists, In progress keeps its head with New Manager and View options while nothing is at work", async () => {
  await drawSidebar();

  expect(buttonsOf(groupNamed("In progress"))).toEqual(
    expect.arrayContaining(["New Manager", "View options"]),
  );
});

const IDEAS = {
  id: "0d1e2f3a-4b5c-4d6e-9f7a-8b9c0d1e2f3a",
  workspaceId: ACME.id,
  title: "Ideas",
  createdAt: 1,
};

const DROP_HINT = "Drag agents here";

function press(target: HTMLElement, type: string, clientY: number): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientY }),
    );
  });
}

test("an empty section draws only its header at rest, and its drop hint while an agent is dragged", async () => {
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = () => {};

  onTestFinished(() => {
    Element.prototype.setPointerCapture = capture;
  });

  const managers = await drawSidebar({
    ...LISTED,
    taskSections: { sections: [IDEAS], entries: [], agentEntries: [] },
  });

  const sections = document.querySelector<HTMLElement>('nav[aria-label="Sections"]');

  if (sections === null) throw new Error("No Sections group is drawn.");
  expect(sections.textContent).toContain("Ideas");
  expect(sections.textContent).not.toContain(DROP_HINT);

  const row = [...managers.querySelectorAll<HTMLElement>("*")].find(
    (each) => each.children.length === 0 && each.textContent === RELEASE.title,
  );

  if (row === undefined) throw new Error("No Release manager row.");
  press(row, "pointerdown", 0);
  press(row, "pointermove", 40);
  expect(sections.textContent).toContain(DROP_HINT);

  press(row, "pointerup", 40);
  await settleWindow();
  expect(sections.textContent).not.toContain(DROP_HINT);
});
