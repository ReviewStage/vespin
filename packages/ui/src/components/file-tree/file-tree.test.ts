// @vitest-environment jsdom

import { act, createElement as h, useState } from "react";
import { expect, test, vi } from "vitest";
import { mount } from "../../testing/mount.js";
import {
  FileTree,
  FileTreeActions,
  FileTreeCheck,
  FileTreeFile,
  FileTreeFolder,
  FileTreeName,
} from "./file-tree.js";

function File({
  path,
  name,
  onToggle,
}: {
  path: string;
  name: string;
  onToggle: () => void;
}): React.JSX.Element {
  return h(FileTreeFile, {
    path,
    children: [
      h(FileTreeName, { key: "name", children: name }),
      h(FileTreeActions, {
        key: "actions",
        children: h(FileTreeCheck, { label: `Viewed ${name}`, checked: false, onToggle }),
      }),
    ],
  });
}

function Tree({
  onSelect,
  onToggle,
}: {
  onSelect: (path: string, apart: boolean) => void;
  onToggle: () => void;
}): React.JSX.Element {
  const [expanded, onExpandedChange] = useState<ReadonlySet<string>>(new Set(["src"]));

  return h(FileTree, {
    label: "Files",
    expanded,
    onExpandedChange,
    onSelect,
    selectedPath: "README.md",
    children: [
      h(FileTreeFolder, {
        key: "src",
        path: "src",
        name: "src",
        children: h(File, { path: "src/seats.ts", name: "seats.ts", onToggle }),
      }),
      h(File, { key: "README.md", path: "README.md", name: "README.md", onToggle }),
    ],
  });
}

function draw() {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  const tree = mount(h(Tree, { onSelect, onToggle }));

  const row = (name: string) => {
    const found = [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((each) =>
      each.textContent?.startsWith(name),
    );

    if (found === undefined) throw new Error(`No row ${name}`);

    return found;
  };

  const press = (key: string, held: KeyboardEventInit = {}) =>
    act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...held }),
      );
    });

  return { tree, row, press, onSelect, onToggle };
}

test("Tab enters on the selected file, and ← and → step out to a folder, fold it, open it, and step back in", async () => {
  const { tree, row, press } = draw();
  expect(tree.querySelector('[tabindex="0"]')).toBe(row("README.md"));

  act(() => row("seats.ts").focus());
  await press("ArrowLeft");
  expect(document.activeElement).toBe(row("src"));
  await press("ArrowLeft");
  expect(row("src").getAttribute("aria-expanded")).toBe("false");
  expect(tree.textContent).not.toContain("seats.ts");
  await press("ArrowRight");
  expect(row("src").getAttribute("aria-expanded")).toBe("true");
  await press("ArrowRight");
  expect(document.activeElement).toBe(row("seats.ts"));
});

test("a press or Enter opens a file, apart with ⌘, and a press on its check only ticks it", async () => {
  const { tree, row, press, onSelect, onToggle } = draw();
  act(() => row("seats.ts").click());
  act(() => row("seats.ts").focus());
  await press("Enter", { metaKey: true });
  expect(onSelect.mock.calls).toEqual([
    ["src/seats.ts", false],
    ["src/seats.ts", true],
  ]);

  act(() => tree.querySelector<HTMLElement>('[aria-label="Viewed seats.ts"]')?.click());
  expect(onToggle).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledTimes(2);
});
