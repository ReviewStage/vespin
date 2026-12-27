import { type AgentChangedFile, CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { treeOrder } from "@repo/features/changed-files";
import { expect, test } from "vitest";
import { CHANGED_NODE, type ChangedNode, changedTree } from "./changes-model.js";

const changed = (path: string): AgentChangedFile => ({
  path,
  previousPath: null,
  status: CHANGED_FILE_STATUS.MODIFIED,
  additions: 1,
  deletions: 0,
  patch: null,
  omitted: null,
});

function drawn(nodes: readonly ChangedNode[], depth = 0): readonly string[] {
  return nodes.flatMap((node) =>
    node.kind === CHANGED_NODE.FILE
      ? [`${"  ".repeat(depth)}${node.file.path}`]
      : [`${"  ".repeat(depth)}${node.name} at ${node.path}`, ...drawn(node.children, depth + 1)],
  );
}

test("changed files nest under their folders, a folder holding only a folder drawn as one row", () => {
  const files = ["README.md", "packages/ui/src/a.ts", "packages/panel/src/b.ts", "apps/web/c.ts"];

  expect(drawn(changedTree(treeOrder(files.map(changed))))).toEqual([
    "apps/web at apps/web",
    "  apps/web/c.ts",
    "packages at packages",
    "  panel/src at packages/panel/src",
    "    packages/panel/src/b.ts",
    "  ui/src at packages/ui/src",
    "    packages/ui/src/a.ts",
    "README.md",
  ]);
});
