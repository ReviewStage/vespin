// @vitest-environment jsdom

/**
 * folder-browser.test.ts -- a folder listed again as a live answer lands: what it gained added and what it lost taken away in place, the folders open staying open.
 */

import assert from "node:assert/strict";
import { FileTree } from "@pierre/trees";
import { test } from "vitest";
import type { FolderEntry } from "./contract.js";
import { browseFolders } from "./folder-browser.js";

const file = (name: string): FolderEntry => ({ name, folder: false });
const folder = (name: string): FolderEntry => ({ name, folder: true });

/** Each folder's first listing, as the tab answers it. */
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
