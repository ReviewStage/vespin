// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FILE_MARK } from "../file-tree/contract.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { FileTreeRows, type FileTreeRowsProps } from "./file-tree-rows.js";

const roots: Root[] = [];

beforeEach(installScrollIntoView);

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function draw(props: Partial<FileTreeRowsProps>) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const opened: [string, boolean][] = [];

  const render = (next: Partial<FileTreeRowsProps>) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(FileTreeRows, {
            file: "",
            onOpen: (path, newTab) => opened.push([path, newTab]),
            ...next,
          }),
        ),
      ),
    );

  render(props);
  const row = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`);

  return { container, opened, render, row };
}

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => document.activeElement?.dispatchEvent(event));

  return event;
}

test("a file opens once by Enter and by a click, and in a new tab with Ctrl held", () => {
  const { opened, row } = draw({ only: ["src/save.ts"] });
  const file = row("src/save.ts");
  act(() => file?.focus());
  press("Enter");
  press("Enter", { ctrlKey: true });
  const face = file?.firstElementChild;
  act(() => face?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  act(() => face?.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));

  expect(opened).toEqual([
    ["src/save.ts", false],
    ["src/save.ts", true],
    ["src/save.ts", false],
    ["src/save.ts", true],
  ]);
});

test("V marks the focused file viewed, a letter the tab answers is left to the tab, and any other is typed in the tree", () => {
  const viewed: string[] = [];

  const { row } = draw({
    only: ["avatar.ts", "json.ts", "sand.ts"],
    marks: [{ path: "avatar.ts", status: FILE_MARK.MODIFIED, viewed: false }],
    onViewed: (path) => viewed.push(path),
    isShortcut: (event) => event.key === "j",
  });

  act(() => row("avatar.ts")?.focus());
  press("v");
  expect(viewed).toEqual(["avatar.ts"]);
  expect(press("j").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(row("avatar.ts"));
  press("s");
  expect(document.activeElement).toBe(row("sand.ts"));
});

test("a search keeps the matching files with the folders that hold them, says when none match, and clearing it brings every file back", () => {
  const only = ["docs/guide.md", "src/save.ts"];
  const { container, render, row } = draw({ only });
  render({ only, query: "SAVE" });
  expect(row("src/save.ts")).not.toBeNull();
  expect(row("docs")).toBeNull();
  render({ only, query: "nothing" });
  expect(container.querySelector('[role="tree"]')).toBeNull();
  expect(container.textContent).not.toBe("");
  render({ only });
  expect(row("docs/guide.md")).not.toBeNull();
});

test("the file shown is selected in the folders above it, opened as they are read", async () => {
  const folders = new Map([
    ["", ["src/", "README.md"]],
    ["src", ["panel/", "app.ts"]],
    ["src/panel", ["save.ts"]],
  ]);

  const { row } = draw({
    file: "src/panel/save.ts",
    listFolder: (path) =>
      Promise.resolve({
        entries: (folders.get(path) ?? []).map((name) => ({
          name: name.replace("/", ""),
          folder: name.endsWith("/"),
        })),
        truncated: false,
      }),
  });

  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  });

  expect(row("src/panel/save.ts")?.getAttribute("aria-selected")).toBe("true");
});
