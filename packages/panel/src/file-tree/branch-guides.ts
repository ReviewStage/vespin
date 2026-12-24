import type { FileTree } from "@pierre/trees";

const GUIDE = '[data-item-section="spacing-item"]';

function foldersOn(path: string): readonly string[] {
  return [...path.matchAll(/\//gu)].map((slash) => path.slice(0, slash.index + 1));
}

function litSheet(path: string | undefined): string {
  if (path === undefined) return "";

  const guides = foldersOn(path).map(
    (folder) => `${GUIDE}[data-ancestor-path="${CSS.escape(folder)}"]`,
  );

  return guides.length === 0
    ? ""
    : `${guides.join(", ")} { border-color: color-mix(in srgb, var(--ui-color-text-muted) 60%, transparent); }`;
}

export function lightBranch(tree: FileTree, root: ShadowRoot): void {
  const sheet = new CSSStyleSheet();
  let lit: string | undefined;

  const light = () => {
    const held = root.activeElement === null ? undefined : tree.getFocusedPath();
    const path = held ?? tree.getSelectedPaths()[0];

    if (path === lit) return;
    lit = path;
    sheet.replaceSync(litSheet(path));
  };

  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  tree.subscribe(light);
  root.addEventListener("focusin", light);
  root.addEventListener("focusout", light);
  light();
}
