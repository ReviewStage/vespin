import type { FileTree } from "@pierre/trees";

const GUIDE = '[data-item-section="spacing-item"]';

function folderAround(tree: FileTree): string {
  const [path = ""] = tree.getSelectedPaths();

  if (!path.endsWith("/")) return path.slice(0, path.lastIndexOf("/") + 1);
  const rows = tree.getVisibleRows(0, tree.getVisibleCount() - 1);

  return rows.find((row) => row.path === path)?.ancestorPaths.at(-1) ?? "";
}

function litSheet(folder: string): string {
  return folder === ""
    ? ""
    : `${GUIDE}[data-ancestor-path="${CSS.escape(folder)}"] { border-color: var(--ui-color-chip-edge-strong); }`;
}

export function lightBranch(tree: FileTree, root: ShadowRoot): void {
  const sheet = new CSSStyleSheet();
  let lit = "";

  const light = () => {
    const folder = folderAround(tree);

    if (folder === lit) return;
    lit = folder;
    sheet.replaceSync(litSheet(folder));
  };

  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  tree.subscribe(light);
  light();
}
