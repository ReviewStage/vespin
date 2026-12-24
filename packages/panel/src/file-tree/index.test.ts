// @vitest-environment jsdom

import assert from "node:assert/strict";
import { test } from "vitest";
import { TREE_STANDING, type TreeStanding } from "./contract.js";
import { fileTree } from "./index.js";

test("a root listed again as a refusal, the repository no longer reached, takes the tree down to the refusal's words, and a root listed after it draws the tree again", async () => {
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

  const refused = told.at(-1);
  tree.listed("", { entries: [{ name: "README.md", folder: false }], truncated: false });

  assert.deepEqual(refused, {
    kind: TREE_STANDING.FAILED,
    notice: "Vespin can no longer reach this repository.",
    retry: false,
  });
  assert.deepEqual(told.at(-1), { kind: TREE_STANDING.DRAWN, cut: false });
  tree.unmount();
  host.remove();
});

test("a letter typed in the tree moves to the next row it starts, letters typed together narrow to one name, and a letter the tab around it answers is left to the tab", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const viewed: string[] = [];

  const tree = fileTree.mount(host, {
    readFolder: () => Promise.resolve({ entries: [], truncated: false }),
    onStanding: () => undefined,
    onOpen: () => undefined,
    onViewed: (path) => viewed.push(path),
    isShortcut: (event) => event.key === "j",
  });

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  tree.only(["avatar.ts", "json.ts", "sand.ts", "save.ts", "view.ts"]);
  tree.mark([{ path: "save.ts", status: "modified", viewed: false }]);

  const focused = () =>
    host
      .querySelector(".file-tree-view:not([hidden]) > *")
      ?.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.dataset.itemPath;

  const type = async (key: string, at: number) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: at });
    host.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));

    return focused();
  };

  assert.equal(await type("s", 1_000), "sand.ts");
  assert.equal(await type("s", 1_100), "save.ts");
  assert.equal(await type("s", 3_000), "sand.ts");
  assert.equal(await type("a", 3_100), "sand.ts");
  assert.equal(await type("v", 3_200), "save.ts");
  assert.deepEqual(viewed, []);
  assert.equal(await type("v", 5_000), "save.ts");
  assert.deepEqual(viewed, ["save.ts"]);
  assert.equal(await type("j", 7_000), "save.ts");
  tree.unmount();
  host.remove();
});

test("Enter on a file opens it once: plain through the row's own click, with Ctrl through the key alone", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const opened: [string, boolean][] = [];

  const tree = fileTree.mount(host, {
    readFolder: () => Promise.resolve({ entries: [], truncated: false }),
    onStanding: () => undefined,
    onOpen: (path, newTab) => opened.push([path, newTab]),
  });

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  tree.only(["save.ts"]);

  const row = host
    .querySelector(".file-tree-view:not([hidden]) > *")
    ?.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"]');

  assert.ok(row);

  const enter = (ctrlKey: boolean) => {
    const init = { ctrlKey, bubbles: true, cancelable: true, composed: true };

    if (row.dispatchEvent(new KeyboardEvent("keydown", { ...init, key: "Enter" })))
      row.dispatchEvent(new MouseEvent("click", init));
  };

  enter(false);
  assert.deepEqual(opened, [["save.ts", false]]);
  enter(true);
  assert.deepEqual(opened.slice(1), [["save.ts", true]]);
  tree.unmount();
  host.remove();
});
