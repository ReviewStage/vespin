// @vitest-environment jsdom

import assert from "node:assert/strict";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act } from "react";
import { afterEach, beforeEach, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";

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

beforeEach(() => {
  installScrollIntoView();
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
  vi.restoreAllMocks();
});

test("leaving the window while ⌃Tab is held stays on the task the reader was on", async () => {
  const selected: string[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_SELECT) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      const { taskId } = request.payload;
      selected.push(taskId);
      void layAppState((now) => ({ tasks: { ...now.tasks, activeTaskId: taskId } }));

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
    },
  });

  handState({}, { tasks: LISTED });
  const visit = await drawAppWindow();

  for (const { id } of TASKS) await visit(`/${ACME.slug}/task/${id}`);

  const before = selected.length;

  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", ctrlKey: true }));
  });

  act(() => {
    window.dispatchEvent(new Event("blur"));
  });

  await settleWindow();

  assert.deepEqual(selected.slice(before), []);
});
