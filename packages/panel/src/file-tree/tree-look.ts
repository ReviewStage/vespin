import type { FileTree } from "@pierre/trees";

const NAME = '[data-type="item"] > [data-item-section="content"]';
const HALVES = `${NAME} [data-truncate-group-container="middle"]`;
const CUT = `${NAME} [data-truncate-container]`;
const CUT_MARK = `${CUT} [data-truncate-marker]`;
const FOLDERS = `${NAME} [data-item-flattened-subitems] > [data-item-flattened-subitem]`;

const OPEN_ROW = '[data-type="item"][data-item-selected="true"]';

const SHEET = `
${OPEN_ROW} { box-shadow: 0 0 0 1px var(--ui-color-border), 0 1px 2px var(--ui-color-shadow-soft); }
${HALVES} > div:first-child, ${FOLDERS} { flex: 0 1 max-content; min-width: 0; }
${HALVES} > div:last-child, ${FOLDERS}:last-child { flex: 0 999999 max-content; min-width: 0; }
${CUT}[data-truncate-container="fruncate"] [data-truncate-content] { direction: ltr; }
${CUT_MARK} { right: 0; left: auto; width: var(--ui-label-fade); color: transparent; mask-image: linear-gradient(to right, transparent, #000); }
${CUT_MARK}::before, ${CUT_MARK}::after { content: none; }
[data-file-tree-virtualized-scroll], [data-file-tree-scrollbar-measure] { scrollbar-width: thin; }
`;

let sheet: CSSStyleSheet | undefined;

export function dress(tree: FileTree): void {
  const root = tree.getFileTreeContainer()?.shadowRoot;

  if (root === null || root === undefined || root.adoptedStyleSheets === undefined) return;

  if (sheet === undefined) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(SHEET);
  }

  if (!root.adoptedStyleSheets.includes(sheet)) {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  }
}
