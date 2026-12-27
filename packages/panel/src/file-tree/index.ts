import { createFileTreeIconResolver, FileTree, getBuiltInSpriteSheet } from "@pierre/trees";
import { REPLAY_LEFT_OUT } from "@repo/ui/session-replay-marks";
import {
  type FileTreeHandle,
  type FileTreeModule,
  type FileTreeProps,
  type FileTypeIcon,
  type ReadFolder,
  type RevealOptions,
  TREE_STANDING,
  type TreeStanding,
} from "./contract.js";
import {
  browseFolders,
  type FolderBrowser,
  keepMarked,
  markAlone,
  repositoryPath,
  treePath,
} from "./folder-browser.js";
import { dress } from "./tree-sheet.js";

const ROW = {
  TYPE: "item",
  FILE: "file",
} as const;

const TREE_LOOK = {
  flattenEmptyDirectories: true,
  density: "compact",
  icons: "complete",
} as const;

const FILE_ICON = {
  SLOT: "file-tree-icon-file",
  DEFAULT_TYPE: "default",
} as const;

function pressedRow(event: Event): HTMLElement | undefined {
  return event
    .composedPath()
    .find(
      (target): target is HTMLElement =>
        target instanceof HTMLElement && target.dataset.type === ROW.TYPE,
    );
}

interface View {
  readonly tree: FileTree;
  readonly frame: HTMLElement;
}

function viewOf(paths: readonly string[]): View {
  const tree = new FileTree({
    ...TREE_LOOK,
    paths,
    initialExpansion: "closed",
  });

  const frame = document.createElement("div");
  frame.className = `file-tree-view ${REPLAY_LEFT_OUT}`;
  tree.render({ containerWrapper: frame });

  return { tree, frame };
}

function entriesOf(read: ReadFolder, onCut: () => void) {
  return (path: string) =>
    read(path).then((listed) => {
      if (!("entries" in listed)) return undefined;

      if (listed.truncated) onCut();

      return listed.entries;
    });
}

function sameStanding(told: TreeStanding, standing: TreeStanding): boolean {
  if (told.kind !== standing.kind) return false;

  if (told.kind === TREE_STANDING.FAILED && standing.kind === TREE_STANDING.FAILED)
    return told.notice === standing.notice && told.retry === standing.retry;

  if ("cut" in told && "cut" in standing) return told.cut === standing.cut;

  return true;
}

const iconResolver = createFileTreeIconResolver(TREE_LOOK.icons);

let spriteSheet: HTMLElement | undefined;

function fileIcon(name: string): FileTypeIcon {
  if (spriteSheet === undefined) {
    spriteSheet = document.createElement("div");
    spriteSheet.setAttribute("aria-hidden", "true");
    spriteSheet.style.position = "absolute";
    spriteSheet.style.width = "0";
    spriteSheet.style.height = "0";
    spriteSheet.style.overflow = "hidden";
    spriteSheet.innerHTML = getBuiltInSpriteSheet(TREE_LOOK.icons);
  }

  if (!spriteSheet.isConnected) document.body.append(spriteSheet);
  const icon = iconResolver.resolveIcon(FILE_ICON.SLOT, name);

  return { symbol: icon.name, type: icon.token ?? FILE_ICON.DEFAULT_TYPE };
}

function mount(host: HTMLElement, props: FileTreeProps): FileTreeHandle {
  let browse: View | undefined;
  let browser: FolderBrowser | undefined;
  let unheard: (() => void) | undefined;
  let whole: View | undefined;
  let everything: readonly string[] | undefined;
  let query = "";
  let marked: string | undefined;
  let taken = false;
  let waiting: { path: string; options: RevealOptions } | undefined;
  let listing = false;
  let cut = false;
  let told: TreeStanding | undefined;

  const tell = (standing: TreeStanding) => {
    if (told !== undefined && sameStanding(told, standing)) return;
    told = standing;
    props.onStanding(standing);
  };

  const standing = (): View | undefined => {
    if (browse === undefined) return undefined;

    if (query.trim() === "" || everything === undefined) return browse;
    whole ??= framed(viewOf(everything));

    return whole;
  };

  const framed = (view: View): View => {
    if (marked !== undefined) markAlone(view.tree, marked, false);
    host.append(view.frame);
    dress(view.tree);

    return view;
  };

  const present = () => {
    const view = standing();

    if (view === undefined) return;
    view.tree.setSearch(query === "" ? null : query);
    const matchless = query.trim() !== "" && view.tree.getSearchMatchingPaths().length === 0;

    for (const each of [browse, whole]) {
      if (each !== undefined) each.frame.hidden = each !== view || matchless;
    }

    tell({ kind: matchless ? TREE_STANDING.NO_MATCH : TREE_STANDING.DRAWN, cut });
  };

  const draw = () => {
    browse = viewOf([]);
    host.replaceChildren(browse.frame);
    dress(browse.tree);
    const tree = browse.tree;
    unheard = tree.subscribe(() => {
      props.onRows?.(tree.getVisibleCount());

      if (query.trim() !== "") present();
    });
    browser = browseFolders(
      browse.tree,
      entriesOf(props.readFolder, () => {
        cut = true;
        present();
      }),
    );

    if (waiting !== undefined) browser.reveal(waiting.path, waiting.options).catch(() => undefined);
    waiting = undefined;
    present();
  };

  const refused = (notice: string, retry: boolean) => {
    unheard?.();
    unheard = undefined;
    browser?.dispose();
    browser = undefined;

    for (const view of [browse, whole]) view?.tree.cleanUp();
    browse = undefined;
    whole = undefined;
    cut = false;
    waiting = marked === undefined ? undefined : { path: marked, options: { focus: false } };
    host.replaceChildren();
    tell({ kind: TREE_STANDING.FAILED, notice, retry });
  };

  const list = () => {
    listing = true;
    host.replaceChildren();
    tell({ kind: TREE_STANDING.READING });
    props.readFolder("").then((root) => {
      listing = false;

      if (taken) return;

      if ("notice" in root)
        tell({ kind: TREE_STANDING.FAILED, notice: root.notice, retry: root.retry });
      else draw();
    });
  };

  const onClick = (event: MouseEvent) => {
    const row = pressedRow(event);
    const path = row?.dataset.itemPath;
    const apart = event.metaKey || event.ctrlKey;
    const view = standing();

    if (apart && view !== undefined) keepMarked(view.tree, marked);

    if (row?.dataset.itemType !== ROW.FILE || path === undefined) return;
    props.onOpen(repositoryPath(path), apart);
  };

  const onKey = (event: KeyboardEvent) => {
    const path = standing()?.tree.getFocusedPath() ?? null;

    if (path === null || path.endsWith("/")) return;

    if (event.key === "Enter") props.onOpen(repositoryPath(path), event.metaKey || event.ctrlKey);
  };

  host.addEventListener("click", onClick);
  host.addEventListener("keydown", onKey);
  list();

  return {
    reveal: (path, options) => {
      marked = path;

      if (whole !== undefined) markAlone(whole.tree, path, false);

      if (browser === undefined) waiting = { path, options };
      else browser.reveal(path, options).catch(() => undefined);
    },
    search: (asked) => {
      query = asked;
      present();
    },
    within: (entries) => {
      whole?.tree.cleanUp();
      whole?.frame.remove();
      whole = undefined;
      everything = entries.map((entry) => treePath(entry.name, entry.folder));
      present();
    },
    listed: (path, listed) => {
      if (browser === undefined) {
        const failed = told?.kind === TREE_STANDING.FAILED;

        if (path === "" && "entries" in listed && failed && !listing && !taken) draw();

        return;
      }

      if (!("entries" in listed)) {
        if (path === "") refused(listed.notice, listed.retry);

        return;
      }

      if (listed.truncated) cut = true;
      browser.relisted(path, listed.entries);
      present();
    },
    relist: () => {
      if (browse !== undefined || listing || taken) return;
      list();
    },
    unmount: () => {
      taken = true;
      host.removeEventListener("click", onClick);
      host.removeEventListener("keydown", onKey);
      unheard?.();
      browser?.dispose();

      for (const view of [browse, whole]) view?.tree.cleanUp();
    },
  };
}

export const fileTree: FileTreeModule = { mount, fileIcon };
