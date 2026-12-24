import { compareTreeSteps } from "@repo/features/changed-files";
import type { TreeNode } from "@repo/ui";
import type { FolderEntry } from "./contract.js";

export type FolderListings = ReadonlyMap<string, readonly FolderEntry[]>;

export function joinedPath(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

export function foldersAbove(path: string): readonly string[] {
  const segments = path.split("/");

  return segments.slice(0, -1).map((_, at) => segments.slice(0, at + 1).join("/"));
}

export function loneFolder(listings: FolderListings, folder: string): string | undefined {
  const [lone, ...others] = listings.get(folder) ?? [];

  return lone?.folder && others.length === 0 ? joinedPath(folder, lone.name) : undefined;
}

export function listingsOf(entries: readonly FolderEntry[]): FolderListings {
  const folders = new Map<string, Map<string, boolean>>([["", new Map()]]);

  for (const { name: path, folder } of entries) {
    const segments = path.split("/");

    segments.forEach((name, at) => {
      const above = segments.slice(0, at).join("/");
      const held = folders.get(above) ?? new Map<string, boolean>();
      folders.set(above, held);
      held.set(name, held.get(name) === true || folder || at < segments.length - 1);
    });

    if (folder && !folders.has(path)) folders.set(path, new Map());
  }

  return new Map(
    [...folders].map(([path, held]) => [
      path,
      [...held].map(([name, folder]) => ({ name, folder })),
    ]),
  );
}

export function matchingPaths(listings: FolderListings, query: string): ReadonlySet<string> {
  const asked = query.trim().toLowerCase();
  const kept = new Set<string>();

  for (const [folder, entries] of listings) {
    for (const entry of entries) {
      const path = joinedPath(folder, entry.name);

      if (!(entry.folder ? `${path}/` : path).toLowerCase().includes(asked)) continue;
      kept.add(path);

      for (const above of foldersAbove(path)) kept.add(above);
    }
  }

  return kept;
}

export interface RowLook {
  readonly file: (path: string, name: string) => Pick<TreeNode, "icon" | "meta">;
  readonly folder: Pick<TreeNode, "icon" | "openIcon">;
}

export function treeNodes(
  listings: FolderListings,
  look: RowLook,
  kept?: ReadonlySet<string> | undefined,
): readonly TreeNode[] {
  const under = (folder: string): readonly TreeNode[] =>
    (listings.get(folder) ?? [])
      .toSorted((a, b) => compareTreeSteps(a.name, a.folder, b.name, b.folder))
      .flatMap((entry): TreeNode[] => {
        const id = joinedPath(folder, entry.name);

        if (kept !== undefined && !kept.has(id)) return [];

        if (!entry.folder) return [{ id, label: entry.name, ...look.file(id, entry.name) }];
        let deepest = id;

        for (
          let next = loneFolder(listings, id);
          next !== undefined;
          next = loneFolder(listings, next)
        )
          deepest = next;
        const label = folder === "" ? deepest : deepest.slice(folder.length + 1);

        return [{ id, label, ...look.folder, children: under(deepest) }];
      });

  return under("");
}
