// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MOTION_DELAY_MS } from "@repo/brand";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { DESKTOP_CAPABILITIES, handCapabilities } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { NewWorkspaceOpener } from "./new-workspace.js";
import { WorkspaceColumn } from "./window-frame.js";
import { useWorkspaceKeys } from "./workspace-keys.js";

/**
 * window-frame.test.ts -- the window's column of workspaces as the developer
 * meets it: a tile to a workspace that ⌃ and its number reach on a desktop
 * app, each tile's hint naming that chord, and + under them opening New
 * workspace.
 */

const PERSONAL: Workspace = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const ACME: Workspace = {
  id: "workspace-acme",
  name: "acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

/** The column under the window's workspace keys, which the window answers wherever the column stands. */
function KeyedColumn({ tasks }: { tasks: TasksControl }): React.JSX.Element {
  useWorkspaceKeys(tasks, true);

  return createElement(WorkspaceColumn, { tasks, onPointerLeave: () => undefined });
}

/** The column over the tasks given, under the window's door to New workspace. */
function mount(tasks: Partial<TasksControl>, onNewWorkspace: () => void = () => undefined) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const render = () =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            NewWorkspaceOpener,
            { value: onNewWorkspace },
            createElement(KeyedColumn, { tasks: { ...tasksControl(), ...tasks } }),
          ),
        ),
      ),
    );

  render();

  return {
    tile: (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`),
    redraw: render,
  };
}

/** The hint hung over a control once the pointer has rested on it. */
function hintOver(control: HTMLElement): string | null | undefined {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  act(() => {
    control.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    control.dispatchEvent(new PointerEvent("pointerenter"));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
  });
  const hint = document.querySelector('[role="tooltip"]')?.textContent;
  vi.useRealTimers();

  return hint;
}

test("+ under the tiles opens New workspace", () => {
  const opened: string[] = [];

  const page = mount({ workspaces: [PERSONAL, ACME], workspace: PERSONAL }, () =>
    opened.push("new"),
  );

  const add = page.tile("New workspace");
  assert.ok(add, "+ stands under the tiles");
  act(() => add.click());

  assert.deepEqual(opened, ["new"]);
});

test("on a desktop app, ⌃ and a workspace's number lists it, and its tile's hint names the workspace and its chord", async () => {
  handCapabilities(DESKTOP_CAPABILITIES);
  const chosen: string[] = [];
  const third: Workspace = { ...ACME, id: "workspace-third", name: "third", slug: "third" };

  const page = mount({
    workspaces: [PERSONAL, ACME, third],
    workspace: PERSONAL,
    onChooseWorkspace: (workspaceId) => chosen.push(workspaceId),
  });

  // Note that the window's state lands on a later render, as main delivers it, so the column is drawn again, as a window settles.
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  page.redraw();

  const press = (key: string, code: string, held: KeyboardEventInit = { ctrlKey: true }) => {
    const event = new KeyboardEvent("keydown", {
      key,
      code,
      bubbles: true,
      cancelable: true,
      ...held,
    });

    act(() => document.body.dispatchEvent(event));

    return event.defaultPrevented;
  };

  // ⌃2 lists the second workspace, read by the key's place, so a French keyboard's ⌃2, which types é, is it too; ⌃1 on the one listed and ⌃4 past the last move nothing, and ⌘2 is no workspace's.
  const second = press("é", "Digit2");
  const listed = press("1", "Digit1");
  const past = press("4", "Digit4");
  const command = press("2", "Digit2", { metaKey: true });

  const tile = page.tile("third");
  assert.ok(tile, "a tile stands for the third workspace");

  assert.deepEqual(chosen, [ACME.id]);
  assert.deepEqual([second, listed, past, command], [true, true, false, false]);
  assert.equal(hintOver(tile), "third⌃3");
});
