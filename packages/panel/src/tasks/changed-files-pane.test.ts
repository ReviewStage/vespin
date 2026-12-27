// @vitest-environment jsdom

import { type AgentChangedFile, CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type ChangedFilesShown, ChangedFilesTree } from "./changed-files-pane.js";

const changed = (path: string): AgentChangedFile => ({
  path,
  previousPath: null,
  status: CHANGED_FILE_STATUS.MODIFIED,
  additions: 3,
  deletions: 1,
  patch: "",
  omitted: null,
});

const FILES = ["packages/ui/src/row.tsx", "packages/ui/src/tree.tsx", "README.md"].map(changed);

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function draw(shown: Partial<ChangedFilesShown> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  const onOpen = vi.fn();
  const onViewed = vi.fn();

  const show = (query: string, files: readonly AgentChangedFile[]) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(ChangedFilesTree, {
            query,
            shown: {
              files,
              current: "README.md",
              viewed: (path) => path === "README.md",
              onViewed,
              onOpen,
              ...shown,
            },
          }),
        ),
      ),
    );

  show("", FILES);

  const row = (name: string) =>
    [...host.querySelectorAll<HTMLElement>("[data-roving-item]")].find((each) =>
      each.textContent?.includes(name),
    );

  return { host, row, show, onOpen, onViewed };
}

const press = (element: HTMLElement | undefined, key: string) =>
  act(() => element?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

test("a chain of folders holding one folder each is one row, and folding it hides its files until a search finds them", () => {
  const { row, show } = draw();
  const folder = row("packages/ui/src");
  expect(folder?.getAttribute("aria-expanded")).toBe("true");
  expect(row("README.md")?.getAttribute("aria-current")).toBe("true");

  act(() => folder?.click());
  expect(row("tree.tsx")).toBeUndefined();

  show("tree", FILES.slice(1, 2));
  expect(row("tree.tsx")).toBeDefined();

  show("", FILES);
  expect(row("tree.tsx")).toBeUndefined();
});

test("a file opens on a press, in a new tab with a modifier, and V marks the focused file viewed, which a press on its mark leaves focused", () => {
  const { host, row, onOpen, onViewed } = draw();
  const file = row("tree.tsx");
  act(() => file?.click());
  act(() => file?.dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true })));
  expect(onOpen.mock.calls).toEqual([
    ["packages/ui/src/tree.tsx", false],
    ["packages/ui/src/tree.tsx", true],
  ]);

  press(file, "v");
  expect(onViewed.mock.calls).toEqual([["packages/ui/src/tree.tsx"]]);

  const checks = [...host.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  act(() => checks[1]?.dispatchEvent(pressed));
  expect(pressed.defaultPrevented).toBe(true);
  expect(checks.map((each) => each.getAttribute("aria-checked"))).toEqual([
    "false",
    "false",
    "true",
  ]);
});

test("Left steps from a file to its folder, then folds it, and Right opens it again", () => {
  const { row } = draw();
  const file = row("tree.tsx");
  act(() => file?.focus());
  press(file, "ArrowLeft");
  const folder = row("packages/ui/src");
  expect(document.activeElement).toBe(folder);

  press(folder, "ArrowLeft");
  expect(folder?.getAttribute("aria-expanded")).toBe("false");

  press(folder, "ArrowRight");
  expect(folder?.getAttribute("aria-expanded")).toBe("true");
});
