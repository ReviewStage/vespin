// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FileTree } from "@pierre/trees";
import { test } from "vitest";
import type { FolderEntry } from "./contract.js";
import { browseFolders } from "./folder-browser.js";

const file = (name: string): FolderEntry => ({ name, folder: false });
const folder = (name: string): FolderEntry => ({ name, folder: true });

const FIRST = new Map<string, readonly FolderEntry[]>([
  ["", [folder("src"), folder("docs"), file("README.md")]],
  ["src", [file("seats.ts")]],
  ["docs", [file("guide.md")]],
]);

test("a root listed again with a file added and a folder gone keeps an open folder open", async () => {
  const tree = new FileTree({
    paths: [],
    initialExpansion: "closed",
    flattenEmptyDirectories: true,
  });

  const browser = browseFolders(tree, (path) => Promise.resolve(FIRST.get(path)));

  await browser.reveal("src/seats.ts", { focus: false });
  browser.relisted("", [folder("src"), file("README.md"), file("CHANGELOG.md")]);

  const item = (path: string) => tree.getItem(path);
  const src = item("src/");

  assert.ok(src !== null && "expand" in src && src.isExpanded(), "src stays open");
  assert.notEqual(item("src/seats.ts"), null);
  assert.notEqual(item("CHANGELOG.md"), null);
  assert.equal(item("docs/"), null);
  assert.equal(item("README.md")?.getPath(), "README.md");
  browser.dispose();
  tree.cleanUp();
});

test("a folder's listing that lands after a parent listed again dropped the folder draws nothing of it", async () => {
  const tree = new FileTree({
    paths: [],
    initialExpansion: "closed",
    flattenEmptyDirectories: true,
  });

  let landDocs: (entries: readonly FolderEntry[]) => void = () => undefined;

  const browser = browseFolders(tree, (path) =>
    path === "docs"
      ? new Promise((resolve) => {
          landDocs = resolve;
        })
      : Promise.resolve(FIRST.get(path)),
  );

  const revealing = browser.reveal("docs/guide.md", { focus: false });

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  browser.relisted("", [folder("src"), file("README.md")]);
  landDocs([file("guide.md")]);
  await revealing;

  assert.equal(tree.getItem("docs/"), null);
  assert.equal(tree.getItem("docs/guide.md"), null);
  browser.dispose();
  tree.cleanUp();
});

test("a focused and selected folder that opens onto a single folder keeps both on the row the two share", async () => {
  const listings = new Map<string, readonly FolderEntry[]>([
    ["", [folder("docs"), folder("src")]],
    ["src", [folder("panel")]],
    ["src/panel", [file("seats.ts")]],
  ]);

  const tree = new FileTree({
    paths: [],
    initialExpansion: "closed",
    flattenEmptyDirectories: true,
  });

  const browser = browseFolders(tree, (path) => Promise.resolve(listings.get(path)));

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  tree.focusPath("src/");
  const src = tree.getItem("src/");

  assert.ok(src !== null && "expand" in src);
  src.select();
  src.expand();

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  assert.equal(tree.getFocusedPath(), "src/panel/");
  assert.deepEqual(tree.getSelectedPaths(), ["src/panel/"]);
  browser.dispose();
  tree.cleanUp();
});
