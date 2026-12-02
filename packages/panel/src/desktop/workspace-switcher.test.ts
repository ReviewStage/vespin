// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MOTION_DELAY_MS } from "@repo/brand";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { dropBelowStart, IconButton, useMenu } from "@repo/ui";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { ActionMenu } from "./action-menu.js";
import { NewWorkspaceOpener } from "./new-workspace.js";
import {
  useWorkspaceMenuDoors,
  WorkspaceSwitcher,
  workspaceMenuGroups,
} from "./workspace-switcher.js";

/**
 * The sidebar's head as the developer meets it: the listed workspace by its
 * name, and the menu of what can be done in that workspace; and a phone's
 * menu, which lists every workspace, New workspace, and Workspace settings,
 * as the phone's head composes it (`phone-account.tsx`). Each press is
 * written down where the sidebar would hand it on.
 */

/** A phone's workspace menu behind a press, as `PhoneAccount` composes it, without the account's items it adds. */
function PhoneMenu({ tasks }: { tasks: TasksControl }): React.JSX.Element | null {
  const menu = useMenu(true);
  const doors = useWorkspaceMenuDoors({ onOpen: () => undefined, onPreload: () => undefined });
  const listed = tasks.workspace;

  if (listed === undefined) return null;

  return createElement(
    Fragment,
    null,
    createElement(IconButton, {
      icon: createElement("span"),
      label: "Workspaces",
      ...menu.trigger(dropBelowStart),
    }),
    menu.drawn === undefined
      ? null
      : createElement(ActionMenu, {
          label: "Workspaces",
          menu: menu.drawn,
          groups: workspaceMenuGroups(listed, tasks, doors),
          onClose: menu.close,
        }),
  );
}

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

const CONNECTED: Workspace = {
  ...ACME,
  role: WORKSPACE_ROLE.ADMIN,
  github: { login: "acme", active: true },
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The head over the tasks given, in sight or folded away, or a phone's menu, under the window's doors to New workspace and Settings. */
function mount(
  tasks: Partial<TasksControl>,
  doors: { onNewWorkspace: () => void; onOpenSettings: (link: SettingsLink) => void } = {
    onNewWorkspace: () => undefined,
    onOpenSettings: () => undefined,
  },
  phone = false,
) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const render = (inSight: boolean) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            OpenSettingsProvider,
            { value: doors.onOpenSettings },
            createElement(
              NewWorkspaceOpener,
              { value: doors.onNewWorkspace },
              phone
                ? createElement(PhoneMenu, { tasks: { ...tasksControl(), ...tasks } })
                : createElement(WorkspaceSwitcher, {
                    tasks: { ...tasksControl(), ...tasks },
                    inSight,
                    newTask: { home: false, onOpen: () => undefined },
                    admin: { onOpen: () => undefined, onPreload: () => undefined },
                  }),
            ),
          ),
        ),
      ),
    );

  render(true);

  return {
    switcher: () => container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]'),
    fold: () => render(false),
    redraw: () => render(true),
  };
}

/** The items of the menu standing open. */
function menuItems(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemcheckbox"]',
    ),
  ];
}

/** Opens the switcher's menu. */
function open(switcher: HTMLButtonElement | null): void {
  assert.ok(switcher, "the menu's press stands");
  act(() => switcher.click());
}

/** An item's label, the words beside its glyph. */
function labelOf(item: HTMLElement): string | null {
  return item.querySelector(".ui-menu-item-label")?.textContent ?? null;
}

/** Chooses the open menu's item by its label. */
function choose(label: string): void {
  const item = menuItems().find((candidate) => labelOf(candidate) === label);
  assert.ok(item, `the menu offers ${label}`);
  act(() => item.click());
}

test("the head names the listed workspace alone, and its menu offers that workspace's row and Workspace settings, each opening Settings on its page, and Invite people for an admin, which opens the Invite card", () => {
  const pressed: unknown[] = [];

  const team = { ...CONNECTED, memberCount: 5 };

  const page = mount(
    { workspaces: [PERSONAL, team], workspace: team },
    { onNewWorkspace: () => pressed.push("new"), onOpenSettings: (link) => pressed.push(link) },
  );

  open(page.switcher());

  const offered = menuItems().map((item) => [
    labelOf(item),
    item.querySelector(".ui-menu-item-detail")?.textContent ?? null,
  ]);

  choose("acme");
  open(page.switcher());
  choose("Workspace settings");
  open(page.switcher());
  choose("Invite people");

  assert.equal(page.switcher()?.textContent, "acme");
  assert.deepEqual(offered, [
    ["acme", "5 members"],
    ["Invite people", null],
    ["Workspace settings", null],
  ]);
  assert.deepEqual(pressed, [
    { page: SETTINGS_VIEW.WORKSPACE, workspaceId: CONNECTED.id },
    { page: SETTINGS_VIEW.WORKSPACE, workspaceId: CONNECTED.id },
  ]);
  assert.equal(
    document.querySelector('[role="dialog"]')?.textContent?.includes("Invite to acme"),
    true,
  );
});

test("a member of a team is offered no Invite people", () => {
  const member = mount({ workspaces: [PERSONAL, ACME], workspace: ACME });
  open(member.switcher());

  assert.deepEqual(menuItems().map(labelOf), ["acme", "Workspace settings"]);
});

test("no workspace listed draws no head, as before the workspaces are read or once signed out", () => {
  const page = mount({ workspaces: [], workspace: undefined });

  assert.equal(page.switcher(), null);
});

test("the head's menu closes when the sidebar folds away", () => {
  const page = mount({ workspaces: [PERSONAL, ACME], workspace: ACME });
  open(page.switcher());
  const opened = menuItems().length;

  page.fold();

  assert.equal(opened, 2);
  assert.deepEqual(menuItems(), []);
});

test("a phone's menu offers the workspaces, the listed one checked and choosing it moving nothing, New workspace, and Workspace settings, which opens Settings on the listed workspace's page", () => {
  const pressed: unknown[] = [];

  const page = mount(
    {
      workspaces: [PERSONAL, CONNECTED],
      workspace: CONNECTED,
      onChooseWorkspace: (workspaceId) => pressed.push(`choose:${workspaceId}`),
    },
    {
      onNewWorkspace: () => pressed.push("new"),
      onOpenSettings: (link) => pressed.push(link),
    },
    true,
  );

  open(page.switcher());
  const offered = menuItems().map((item) => [labelOf(item), item.getAttribute("aria-checked")]);
  choose("acme");
  open(page.switcher());
  choose("Personal");
  open(page.switcher());
  choose("New workspace");
  open(page.switcher());
  choose("Workspace settings");

  assert.deepEqual(offered, [
    ["Personal", "false"],
    ["acme", "true"],
    ["New workspace", null],
    ["Workspace settings", null],
  ]);
  assert.deepEqual(pressed, [
    `choose:${PERSONAL.id}`,
    "new",
    { page: SETTINGS_VIEW.WORKSPACE, workspaceId: CONNECTED.id },
  ]);
});

test("a phone's menu: a workspace's row hangs its card while the pointer rests on it: its name and who shares it", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class implements ResizeObserver {
      constructor(private readonly heard: ResizeObserverCallback) {}
      observe(): void {
        this.heard([], this);
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  );

  const page = mount(
    { workspaces: [PERSONAL, { ...ACME, memberCount: 5 }], workspace: PERSONAL },
    undefined,
    true,
  );

  open(page.switcher());
  const row = menuItems().find((item) => labelOf(item) === "acme") ?? assert.fail("no acme row");

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  act(() => {
    row.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
  });
  const card = document.querySelector("[data-workspace-card]");

  assert.match(card?.textContent ?? "", /acme/);
  assert.match(card?.textContent ?? "", /5 members/);
});

test("two workspaces named alike are two items of a phone's menu", () => {
  const twin: Workspace = { ...ACME, id: "workspace-twin", slug: "acme-2" };
  const page = mount({ workspaces: [PERSONAL, ACME, twin], workspace: PERSONAL }, undefined, true);
  open(page.switcher());

  assert.deepEqual(menuItems().map(labelOf).slice(0, 3), ["Personal", "acme", "acme"]);
});

test("each workspace in a phone's menu wears its tile, its first letter, and a rename keeps the tile's hue", () => {
  const tiles = (workspaces: readonly Workspace[]) => {
    const page = mount({ workspaces, workspace: workspaces[0] }, undefined, true);
    open(page.switcher());

    const drawn = menuItems()
      .map((item) => item.querySelector(".ui-avatar[data-outline='tile']"))
      .filter((tile) => tile !== null)
      .map((tile) => [tile.textContent, tile.getAttribute("data-hue")]);

    // Each reading stands alone, so the next finds only its own menu.
    for (const root of roots.splice(0)) act(() => root.unmount());
    document.body.innerHTML = "";

    return drawn;
  };

  const before = tiles([PERSONAL, CONNECTED]);
  assert.deepEqual(
    before.map(([letter]) => letter),
    ["P", "A"],
    "a tile stands beside each workspace and on no other item",
  );
  const renamed = tiles([PERSONAL, { ...CONNECTED, name: "Zenith" }]);
  assert.equal(renamed[1]?.[0], "Z");
  assert.equal(renamed[1]?.[1], before[1]?.[1], "the hue is the workspace's, not its name's");
  // An emoji is one character to a reader, though two to a string.
  assert.equal(tiles([{ ...PERSONAL, name: "🐙 Octo" }])[0]?.[0], "🐙");
});

test("each workspace in a phone's menu says who shares it under its name, to the eye and to a screen reader, as the head does: the account's own first workspace of one as personal, a team's members counted, and nothing where the service counts none", () => {
  const solo: Workspace = { ...ACME, id: "workspace-solo", name: "Solo", memberCount: 1 };
  const uncounted: Workspace = { ...ACME, id: "workspace-uncounted", name: "Uncounted" };

  const page = mount(
    {
      workspaces: [
        { ...PERSONAL, memberCount: 1 },
        { ...CONNECTED, memberCount: 5 },
        solo,
        uncounted,
      ],
      workspace: CONNECTED,
    },
    undefined,
    true,
  );

  open(page.switcher());

  const rows = menuItems()
    .slice(0, 4)
    .map((item) => [
      labelOf(item),
      item.querySelector(".ui-menu-item-detail")?.textContent,
      item.getAttribute("aria-label"),
    ]);

  assert.deepEqual(rows, [
    ["Personal", "Personal workspace", "Personal, Personal workspace"],
    ["acme", "5 members", "acme, 5 members"],
    ["Solo", "1 member", "Solo, 1 member"],
    ["Uncounted", undefined, null],
  ]);
});

test("the head says who shares the workspace to a screen reader: its members counted, the account's own first workspace of one as personal, a team of one as its one member, and nothing where the service counts none", () => {
  const shared = (memberCount?: number, first = true) => {
    const workspace = memberCount === undefined ? ACME : { ...ACME, memberCount };

    const page = mount({
      workspaces: first ? [workspace, PERSONAL] : [PERSONAL, workspace],
      workspace,
    });

    const head = page.switcher();
    const heard = head?.getAttribute("aria-label");

    for (const root of roots.splice(0)) act(() => root.unmount());
    document.body.innerHTML = "";

    return heard;
  };

  assert.equal(shared(5), "Workspace: acme, 5 members");
  assert.equal(shared(1), "Workspace: acme, Personal workspace");
  assert.equal(shared(1, false), "Workspace: acme, 1 member");
  assert.equal(shared(undefined), "Workspace: acme");
});
