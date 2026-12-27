// @vitest-environment jsdom

import { TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { PersonPage } from "./person-page.js";

const WORKSPACE: Workspace = {
  id: "workspace-personal",
  name: "Ada Lovelace",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const ME = "user-ada";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("your own profile draws its usage and activity cards without a duplicate React key", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

  fakeActs({
    act: (_request: AnyAct): Promise<FakeActAnswer> =>
      Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined }),
  });

  handState(
    {},
    {
      tasks: {
        ...stateWith({}, {}).tasks,
        workspaces: [WORKSPACE],
        workspacesStatus: TASKS_READ.READY,
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        windowRouter().provide(
          createElement(PersonPage, {
            tasks: tasksControl({ me: ME, workspace: WORKSPACE, workspaces: [WORKSPACE] }),
            userId: ME,
            name: "Ada Lovelace",
          }),
        ),
      ),
    ),
  );

  await vi.waitFor(() => expect(container.textContent).toContain("Usage"));

  const keyErrors = logged.mock.calls.filter((call) =>
    call.some((part) => String(part).includes("same key")),
  );

  expect(keyErrors).toEqual([]);
});
