import type { FileTree, FileTreeVisibleRow } from "@pierre/trees";

const TYPING_LAPSE_MS = 500;
const TYPED = /^[\p{L}\p{N}._-]$/u;

function shownName(row: FileTreeVisibleRow): string {
  return (row.flattenedSegments?.[0]?.name ?? row.name).toLowerCase();
}

function matchFrom(tree: FileTree, typed: string): string | undefined {
  const rows = tree.getVisibleRows(0, tree.getVisibleCount() - 1);
  const [first = ""] = typed;
  const cycling = [...typed].every((letter) => letter === first);
  const wanted = cycling ? first : typed;
  const start = Math.max(tree.getFocusedIndex(), 0) + (cycling ? 1 : 0);

  return [...rows.slice(start), ...rows.slice(0, start)].find((row) =>
    shownName(row).startsWith(wanted),
  )?.path;
}

export interface TypeAhead {
  readonly typing: (tree: FileTree, event: KeyboardEvent) => boolean;
  readonly press: (tree: FileTree, event: KeyboardEvent) => boolean;
}

export function typeAhead(): TypeAhead {
  let typed = "";
  let pressedAt = 0;
  let landed: string | null = null;

  const typing = (tree: FileTree, event: KeyboardEvent): boolean =>
    typed !== "" &&
    event.timeStamp - pressedAt < TYPING_LAPSE_MS &&
    tree.getFocusedPath() === landed;

  const press = (tree: FileTree, event: KeyboardEvent): boolean => {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;

    if (!TYPED.test(event.key)) return false;
    const going = typing(tree, event);

    if (event.shiftKey && !going) return false;
    const letter = event.key.toLowerCase();
    typed = going ? typed + letter : letter;
    pressedAt = event.timeStamp;
    const match = matchFrom(tree, typed);

    if (match !== undefined) tree.scrollToPath(match, { focus: true, offset: "nearest" });
    landed = tree.getFocusedPath();

    return true;
  };

  return { typing, press };
}
