// @vitest-environment jsdom

/**
 * index.test.ts -- the file tree mounted beside a File tab: a root listed again as a refusal takes the tree down to its words.
 */

import assert from "node:assert/strict";
import { test } from "vitest";
import { TREE_STANDING, type TreeStanding } from "./contract.js";
import { fileTree } from "./index.js";

test("a root listed again as a refusal, the repository no longer reached, takes the tree down to the refusal's words", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const told: TreeStanding[] = [];

  const tree = fileTree.mount(host, {
    readFolder: () =>
      Promise.resolve({ entries: [{ name: "README.md", folder: false }], truncated: false }),
    onStanding: (standing) => told.push(standing),
    onOpen: () => undefined,
  });

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  tree.listed("", { notice: "Vespin can no longer reach this repository.", retry: false });

  assert.deepEqual(told.at(-1), {
    kind: TREE_STANDING.FAILED,
    notice: "Vespin can no longer reach this repository.",
    retry: false,
  });
  tree.unmount();
  host.remove();
});
