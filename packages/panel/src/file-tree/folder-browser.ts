import {
  type FolderEntry,
  type FolderListing,
  type ReadFolder,
  TREE_STANDING,
  type TreeStanding,
} from "./contract.js";
import { type FolderListings, foldersAbove, joinedPath, loneFolder } from "./folder-tree.js";

export interface BrowsedFolders {
  readonly standing: TreeStanding;
  readonly listings: FolderListings;
  readonly open: ReadonlySet<string>;
}

export interface FolderBrowser {
  readonly now: () => BrowsedFolders;
  readonly subscribe: (hear: () => void) => () => void;
  readonly setOpen: (open: Iterable<string>) => void;
  readonly reveal: (path: string) => Promise<boolean>;
  readonly listed: (folder: string, listing: FolderListing) => void;
  readonly relist: () => void;
  readonly dispose: () => void;
}

export const NOTHING_BROWSED: BrowsedFolders = {
  standing: { kind: TREE_STANDING.READING },
  listings: new Map(),
  open: new Set(),
};

function under(folder: string, path: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

function chainTop(listings: FolderListings, folder: string): string {
  const above = foldersAbove(folder).at(-1);

  return above !== undefined && loneFolder(listings, above) === folder
    ? chainTop(listings, above)
    : folder;
}

function sameEntries(a: readonly FolderEntry[], b: readonly FolderEntry[]): boolean {
  const kinds = new Map(a.map((entry) => [entry.name, entry.folder]));

  return a.length === b.length && b.every((entry) => kinds.get(entry.name) === entry.folder);
}

interface Settled extends Partial<Omit<BrowsedFolders, "open">> {
  readonly open?: Iterable<string>;
}

export function browseFolders(readFolder: ReadFolder): FolderBrowser {
  const hearers = new Set<() => void>();
  const reading = new Map<string, Promise<boolean>>();
  let now = NOTHING_BROWSED;
  let revealing = 0;

  const settle = (next: Settled): void => {
    const { standing, listings, open: asked } = { ...now, ...next };
    const open = new Set(asked);

    for (const folder of open) {
      const lone = loneFolder(listings, folder);

      if (lone !== undefined) open.add(lone);
    }

    now = { standing, listings, open };

    for (const [folder, entries] of listings) {
      for (const entry of entries) {
        const path = joinedPath(folder, entry.name);

        if (entry.folder && open.has(path)) void list(path);
      }
    }

    for (const hear of hearers) hear();
  };

  const take = (folder: string, listing: FolderListing): boolean => {
    if ("notice" in listing) {
      if (folder === "") {
        reading.clear();
        settle({
          standing: {
            kind: TREE_STANDING.FAILED,
            notice: listing.notice,
            retry: listing.retry,
          },
          listings: new Map(),
        });
      } else {
        const top = chainTop(now.listings, folder);
        settle({ open: [...now.open].filter((path) => !under(top, path)) });
      }

      return false;
    }

    const kept = new Set(
      listing.entries
        .filter((entry) => entry.folder)
        .map((entry) => joinedPath(folder, entry.name)),
    );

    const gone = (now.listings.get(folder) ?? [])
      .filter((entry) => entry.folder)
      .map((entry) => joinedPath(folder, entry.name))
      .filter((path) => !kept.has(path));

    const stands = (path: string) => !gone.some((dropped) => under(dropped, path));

    for (const path of [...reading.keys()]) if (!stands(path)) reading.delete(path);
    const cut = "cut" in now.standing && now.standing.cut;
    settle({
      standing: { kind: TREE_STANDING.DRAWN, cut: cut || listing.truncated },
      listings: new Map([...now.listings].filter(([path]) => stands(path))).set(
        folder,
        listing.entries,
      ),
      open: [...now.open].filter(stands),
    });

    return true;
  };

  const list = (folder: string): Promise<boolean> => {
    const standing = reading.get(folder);

    if (standing !== undefined) return standing;

    if (now.listings.has(folder)) return Promise.resolve(true);

    const asked = readFolder(folder).then((listing) => {
      if (reading.get(folder) !== asked) return false;
      reading.delete(folder);

      return take(folder, listing);
    });

    reading.set(folder, asked);

    return asked;
  };

  void list("");

  return {
    now: () => now,
    subscribe: (hear) => {
      hearers.add(hear);

      return () => hearers.delete(hear);
    },
    setOpen: (open) => settle({ open }),
    reveal: async (path) => {
      revealing += 1;
      const ticket = revealing;

      for (const folder of ["", ...foldersAbove(path)]) {
        const listed = await list(folder);

        if (ticket !== revealing || !listed) return false;

        if (folder !== "" && !now.open.has(folder)) settle({ open: [...now.open, folder] });
      }

      return true;
    },
    listed: (folder, listing) => {
      const before = now.listings.get(folder);
      const failed = now.standing.kind === TREE_STANDING.FAILED && folder === "";

      if ("notice" in listing) {
        if (folder === "" && before !== undefined) take(folder, listing);

        return;
      }

      if (before === undefined && !failed) return;
      const cut = "cut" in now.standing && now.standing.cut;

      if (
        before !== undefined &&
        sameEntries(before, listing.entries) &&
        (cut || !listing.truncated)
      )
        return;
      take(folder, listing);
    },
    relist: () => {
      if (now.standing.kind !== TREE_STANDING.FAILED) return;
      settle({ standing: { kind: TREE_STANDING.READING } });
      void list("");
    },
    dispose: () => {
      reading.clear();
      hearers.clear();
    },
  };
}
