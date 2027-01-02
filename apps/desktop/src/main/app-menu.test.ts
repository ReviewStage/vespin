import { Array as Arr } from "effect";
import type { MenuItemConstructorOptions } from "electron";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { menuBarDrawer } from "./app-menu";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function menuBar() {
  const setMenu = vi.fn<(template: MenuItemConstructorOptions[]) => void>();

  return { setMenu, ...menuBarDrawer({ appName: "Vespin", packaged: false }, setMenu) };
}

const updateMenu = (act: "check" | "restart") => ({
  update: { act, onCheck: () => {}, onInstall: () => {}, onOpenLatest: () => {} },
});

test("menu changes in one turn set the menu once, with the latest state", () => {
  const { setMenu, show } = menuBar();
  show();
  show(updateMenu("check"));
  show({ developerTools: true });
  show(updateMenu("restart"));
  expect(setMenu).not.toHaveBeenCalled();

  vi.runAllTimers();
  expect(setMenu).toHaveBeenCalledOnce();
  const drawn = JSON.stringify(setMenu.mock.lastCall);
  expect(drawn).toContain("Restart to Update");
  expect(drawn).toContain("Developer Tools");
  expect(drawn).not.toContain("Check for Updates");

  show(updateMenu("check"));
  vi.runAllTimers();
  expect(setMenu).toHaveBeenCalledTimes(2);
});

test("canceling drops a menu change not yet drawn", () => {
  const { setMenu, show, cancel } = menuBar();
  show();
  cancel();
  vi.runAllTimers();
  expect(setMenu).not.toHaveBeenCalled();
});

test("Edit pastes without formatting from both of its standard keys, showing one item", () => {
  const { setMenu, show } = menuBar();
  show();
  vi.runAllTimers();

  const edit = setMenu.mock.lastCall?.[0].find((menu) => menu.label === "Edit")?.submenu;
  const items = Arr.isArray(edit) ? edit : [];

  expect(
    items
      .filter((item) => item.role === "pasteAndMatchStyle")
      .map((item) => [item.accelerator, item.visible !== false]),
  ).toEqual([
    ["CommandOrControl+Alt+Shift+V", true],
    ["CommandOrControl+Shift+V", false],
  ]);
});
