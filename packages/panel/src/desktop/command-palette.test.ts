// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  PRODUCT_PALETTE_FILTER,
  PRODUCT_PALETTE_KIND,
  PRODUCT_SURFACE_EVENT,
} from "@repo/features/analytics";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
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
