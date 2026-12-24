import type { FileTree, FileTreeDirectoryHandle } from "@pierre/trees";
import type { FolderEntry, RevealOptions } from "./contract.js";

export function treePath(path: string, folder: boolean): string {
  return folder ? `${path}/` : path;
}

export function repositoryPath(treeId: string): string {
  return treeId.endsWith("/") ? treeId.slice(0, -1) : treeId;
}

function joined(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

function entriesByName(entries: readonly FolderEntry[]): ReadonlyMap<string, boolean> {
  return new Map(entries.map((entry) => [entry.name, entry.folder]));
}

function folderItem(tree: FileTree, folder: string): FileTreeDirectoryHandle | undefined {
  const item = tree.getItem(treePath(folder, true));

  return item !== null && "expand" in item ? item : undefined;
}

export function keepMarked(tree: FileTree, id: string | undefined): void {
  for (const selected of tree.getSelectedPaths()) {
    if (selected !== id) tree.getItem(selected)?.deselect();
  }

  const item = id === undefined ? null : tree.getItem(id);

  if (item !== null && !item.isSelected()) item.select();
}

export function markAlone(tree: FileTree, id: string, focus: boolean): void {
  keepMarked(tree, id);

  if (tree.getItem(id) === null) return;
  tree.scrollToPath(id, { focus, offset: "center" });
}

function foldersAbove(path: string): readonly string[] {
  const segments = path.split("/");

  return ["", ...segments.slice(0, -1).map((_, at) => segments.slice(0, at + 1).join("/"))];
}

export interface FolderBrowser {
  readonly reveal: (path: string, options: RevealOptions) => Promise<void>;
  readonly relisted: (folder: string, entries: readonly FolderEntry[]) => void;
  readonly dispose: () => void;
}

export type ListEntries = (path: string) => Promise<readonly FolderEntry[] | undefined>;

export function browseFolders(tree: FileTree, readFolder: ListEntries): FolderBrowser {
  const listings = new Map<string, Promise<boolean>>();
  const unlisted = new Set<string>();
  const children = new Map<string, ReadonlyMap<string, boolean>>();
  let revealing = 0;

  const opened = (folder: string): boolean => folderItem(tree, folder)?.isExpanded() === true;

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
        const held = tree.getFocusedPath() === treePath(folder, true);
        const selected = folderItem(tree, folder)?.isSelected() === true;
        tree.batch(
          added.map((entry) => ({ type: "add", path: treePath(entry.path, entry.folder) })),
        );
        const [lone, ...others] = added;

        if (folder !== "" && lone?.folder && others.length === 0) {
          folderItem(tree, lone.path)?.expand();

          if (held) tree.focusPath(treePath(lone.path, true));

          if (selected) keepMarked(tree, treePath(lone.path, true));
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

      if (ticket !== revealing || !listed) return;
      const item = folder === "" ? undefined : folderItem(tree, folder);

      if (item !== undefined && !item.isExpanded()) item.expand();
    }

    markAlone(tree, path, options.focus);
  };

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
