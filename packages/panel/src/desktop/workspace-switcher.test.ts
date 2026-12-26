// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { handState, stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { PhoneAccount } from "./phone-account.js";
import { WorkspaceSwitcher } from "./workspace-switcher.js";

const OWNED: Workspace = {
  id: "workspace-1",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function draw(workspace: Workspace, element: ReactElement): HTMLElement {
  handState(
    {},
    {
      tasks: {
        ...stateWith({}, {}).tasks,
        workspaces: [workspace],
        workspacesStatus: TASKS_READ.READY,
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(windowRouter().provide(element))));

  return container;
}

function switcher(workspace: Workspace): ReactElement {
  return createElement(WorkspaceSwitcher, {
    tasks: tasksControl({ workspace, workspaces: [workspace] }),
    inSight: true,
    admin: { onOpen: () => undefined, onPreload: () => undefined },
  });
}

function menuRows(container: HTMLElement): (string | null)[] {
  act(() => container.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.click());

  return [...document.querySelectorAll('[role^="menuitem"]')].map((row) => row.textContent);
}

test("the sidebar's workspace menu leaves Settings to the gear at the sidebar's foot", () => {
  expect(menuRows(draw(OWNED, switcher(OWNED)))).toEqual(["Invite people"]);
});

test("a member with nothing to do in the workspace menu sees the name and no menu", () => {
  const joined: Workspace = { ...OWNED, role: WORKSPACE_ROLE.MEMBER };
  const container = draw(joined, switcher(joined));

  expect(container.textContent).toBe("Acme");
  expect(container.querySelector("button")).toBeNull();
});

test("the phone's menu holds one Settings row", () => {
  const container = draw(
    OWNED,
    createElement(PhoneAccount, {
      tasks: tasksControl({ workspace: OWNED, workspaces: [OWNED] }),
      account: { status: ACCOUNT_STATUS.SIGNED_OUT },
      onSettings: () => undefined,
      onSignOut: () => Promise.resolve(),
    }),
  );

  expect(menuRows(container).filter((row) => row?.includes("ettings"))).toEqual(["Settings"]);
});
