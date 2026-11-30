// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { TaskSummary } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { usePinnedTabTasks } from "./use-pinned-tab-tasks.js";

/**
 * use-pinned-tab-tasks.test.ts -- a pinned tab's task the list lets go is
 * asked of the host again, though the window was drawn once the list
 * already held it, as a window is drawn only after its first read.
 * Synthetic tasks.
 */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const AT = 1_792_000_000_000;

const PINNED: TaskSummary = {
  id: "5c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  workspaceId: "workspace-acme",
  name: "Teammate invitations",
  createdAt: AT,
  updatedAt: AT,
  repository: "acme/relay",
};

const OTHER: TaskSummary = {
  ...PINNED,
  id: "6d2f3e4a-5b6c-4d7e-9f8a-0b1c2d3e4f5a",
  name: "Usage billing",
};

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

test("a pinned tab's task the list lets go is asked again, the window drawn once the list held it", async () => {
  const asked: unknown[] = [];
  fakeActPort({
    [ACT_KIND.TASKS_LOAD]: (payload) => {
      asked.push(payload);

      return Promise.resolve();
    },
  });
  const following = taskListFollowing();
  following.write(1, { tasks: [PINNED, OTHER] });
  await vi.waitFor(() => assert.equal(following.collections.tasks.size, 2));

  function Pins(): null {
    usePinnedTabTasks([{ task: PINNED.id }], following.collections.tasks);

    return null;
  }

  root = createRoot(document.createElement("div"));
  act(() => root?.render(createElement(Pins)));
  assert.deepEqual(asked, [], "a task the list holds is not asked");

  // The live set leaves the pinned task out.
  act(() =>
    following.deliver({ version: 2, moved: [{ key: ["tasks"], rows: [], ids: [OTHER.id] }] }),
  );

  await vi.waitFor(() => assert.deepEqual(asked, [{ taskId: PINNED.id }]));
  following.stop();
});
