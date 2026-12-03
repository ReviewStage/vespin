import type { FileTree, FileTreeDirectoryHandle } from "@pierre/trees";
import type { FolderEntry, RevealOptions } from "./contract.js";

/**
 * folder-browser.ts -- the repository listed into Pierre's tree a folder at a time: a folder's entries read the first time it opens, and a path revealed by listing and opening each folder above it.
 *
 * Pierre's tree holds paths, not a loader, so the listing is driven from
 * outside it: each folder enters the tree empty, and the tree's own change
 * notice, which an open raises, is when a folder open but not yet listed
 * is read. A folder is read once; one that could not be read closes again,
 * so opening it once more reads it again. A folder read may be listed again
 * as a live answer lands (`relisted`): what it gained is added and what it
 * lost taken away by path, never the tree drawn anew, so the folders open
 * stay open. A folder listed that holds one
 * folder and nothing else opens that one too, because the tree draws such
 * a chain as one row (`flattenEmptyDirectories`), the row stands for the
 * folder at its end, and that one must open for the row to read as opened. Pierre names a folder by its path
 * with a trailing slash, which is added and taken off at this file's edges,
 * so the repository's own paths are all the rest of the panel sees.
 */

/** The path Pierre's tree names an entry by: a folder's ends in a slash. */
export function treePath(path: string, folder: boolean): string {
  return folder ? `${path}/` : path;
}

/** The repository's path of an entry the tree names. */
export function repositoryPath(treeId: string): string {
  return treeId.endsWith("/") ? treeId.slice(0, -1) : treeId;
}

/** An entry's path from the root, by the folder it stands in. */
function joined(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

/** A folder's entries by name, each with whether it is a folder itself. */
function entriesByName(entries: readonly FolderEntry[]): ReadonlyMap<string, boolean> {
  return new Map(entries.map((entry) => [entry.name, entry.folder]));
}

/** The folder's entry in the tree, where it stands there. */
function folderItem(tree: FileTree, folder: string): FileTreeDirectoryHandle | undefined {
  const item = tree.getItem(treePath(folder, true));

  return item !== null && "expand" in item ? item : undefined;
}

/**
 * Marks one entry as the one shown, or none, where a ⌘-press had added
 * others to the marks or taken it from them, leaving the tree where it is
 * scrolled.
 */
export function keepMarked(tree: FileTree, id: string | undefined): void {
  for (const selected of tree.getSelectedPaths()) {
    if (selected !== id) tree.getItem(selected)?.deselect();
  }

  const item = id === undefined ? null : tree.getItem(id);

  if (item !== null && !item.isSelected()) item.select();
}

/** Marks one entry as the one shown, as `keepMarked` does, and scrolls it to the middle of the tree. */
export function markAlone(tree: FileTree, id: string, focus: boolean): void {
  keepMarked(tree, id);

  if (tree.getItem(id) === null) return;
  tree.scrollToPath(id, { focus, offset: "center" });
}

/** The folders a path stands in, the root first and the nearest last. */
function foldersAbove(path: string): readonly string[] {
  const segments = path.split("/");

  return ["", ...segments.slice(0, -1).map((_, at) => segments.slice(0, at + 1).join("/"))];
}

/** The tree listed as it opens: reveal a path in it, list a folder again, and stop listing. */
export interface FolderBrowser {
  /** Lists and opens each folder above a file, then marks it and scrolls to it; answers once it has. */
  readonly reveal: (path: string, options: RevealOptions) => Promise<void>;
  /** A folder listed already, listed again: what it gained added and what it lost taken away, by path; a folder not yet listed is left to its first listing. */
  readonly relisted: (folder: string, entries: readonly FolderEntry[]) => void;
  readonly dispose: () => void;
}

/** Lists one folder's entries, or nothing where it could not be listed. */
export type ListEntries = (path: string) => Promise<readonly FolderEntry[] | undefined>;

/** Lists the repository into the tree given, the root first, each folder as it opens. */
export function browseFolders(tree: FileTree, readFolder: ListEntries): FolderBrowser {
  // Each folder's listing, read or in flight, the folders in the tree not yet read, and each listed folder's entries by name, whether each is a folder.
  const listings = new Map<string, Promise<boolean>>();
  const unlisted = new Set<string>();
  const children = new Map<string, ReadonlyMap<string, boolean>>();
  let revealing = 0;

  const opened = (folder: string): boolean => folderItem(tree, folder)?.isExpanded() === true;

  // Note that a folder that could not be read is closed, because the tree
  // reads an open one on every change it notices and would ask again at once.
  const missed = (folder: string): boolean => {
    listings.delete(folder);

    if (folder === "") return false;
    unlisted.add(folder);
    folderItem(tree, folder)?.collapse();

    return false;
  };

  const list = (folder: string): Promise<boolean> => {
    const standing = listings.get(folder);

    if (standing !== undefined) return standing;
    unlisted.delete(folder);

    // Note that a listing landing after its folder was taken away, as a parent listed again drops it, adds nothing, since adding its paths would draw the folder again.
    const current = () => listings.get(folder) === listing;

    const listing: Promise<boolean> = readFolder(folder).then(
      (entries) => {
        if (!current()) return false;

        if (entries === undefined) return missed(folder);

        const added = entries.map((entry) => ({
          path: joined(folder, entry.name),
          folder: entry.folder,
        }));

        children.set(folder, entriesByName(entries));

        for (const entry of added) if (entry.folder) unlisted.add(entry.path);
        tree.batch(
          added.map((entry) => ({ type: "add", path: treePath(entry.path, entry.folder) })),
        );
        // Note that the root is no row of its own, so a lone folder there is drawn as itself.
        const [lone, ...others] = added;

        if (folder !== "" && lone?.folder && others.length === 0) {
          folderItem(tree, lone.path)?.expand();
        }

        return true;
      },
      () => current() && missed(folder),
    );

    listings.set(folder, listing);

    return listing;
  };

  const unsubscribe = tree.subscribe(() => {
    for (const folder of [...unlisted]) if (opened(folder)) list(folder);
  });

  list("");

  const reveal = async (path: string, options: RevealOptions): Promise<void> => {
    revealing += 1;
    const ticket = revealing;

    for (const folder of foldersAbove(path)) {
      const listed = await list(folder);

      // A later reveal stands in for this one, and a folder unread ends it.
      if (ticket !== revealing || !listed) return;
      const item = folder === "" ? undefined : folderItem(tree, folder);

      if (item !== undefined && !item.isExpanded()) item.expand();
    }

    markAlone(tree, path, options.focus);
  };

  // Note that a folder taken away takes what was listed under it too, so a folder of that path listed again later is read anew.
  const forgetUnder = (folder: string): void => {
    const under = (path: string) => path === folder || path.startsWith(`${folder}/`);

    for (const known of [listings, children]) {
      for (const path of [...known.keys()]) if (under(path)) known.delete(path);
    }

    for (const path of [...unlisted]) if (under(path)) unlisted.delete(path);
  };

  const relisted = (folder: string, entries: readonly FolderEntry[]): void => {
    const before = children.get(folder);

    if (before === undefined) return;
    const after = entriesByName(entries);
    const gone = [...before].filter(([name, isFolder]) => after.get(name) !== isFolder);
    const gained = [...after].filter(([name, isFolder]) => before.get(name) !== isFolder);

    if (gone.length === 0 && gained.length === 0) return;
    children.set(folder, after);

    for (const [name, isFolder] of gone) if (isFolder) forgetUnder(joined(folder, name));

    for (const [name, isFolder] of gained) if (isFolder) unlisted.add(joined(folder, name));
    tree.batch([
      ...gone.map(([name, isFolder]) => ({
        type: "remove" as const,
        path: treePath(joined(folder, name), isFolder),
        recursive: isFolder,
      })),
      ...gained.map(([name, isFolder]) => ({
        type: "add" as const,
        path: treePath(joined(folder, name), isFolder),
      })),
    ]);
  };

  return { reveal, relisted, dispose: unsubscribe };
}
