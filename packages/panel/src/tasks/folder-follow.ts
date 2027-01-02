import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import type { LiveReadSource } from "@repo/host/read-transport";
import type { FolderListing, ReadFolder } from "../file-tree/contract.js";
import { followRows, readDrawn } from "../source-reads.js";
import { listingOf } from "./folder-listings.js";

type FolderSource = (path: string) => LiveReadSource<TasksTreeAnswer>;

export interface FolderFollow {
  readonly read: ReadFolder;
  readonly release: () => void;
}

export type FollowFolders = (
  onListing: (path: string, listing: FolderListing) => void,
) => FolderFollow;

export function followFolders(
  sourceOf: FolderSource,
  unlisted: TasksTreeAnswer,
  onListing: (path: string, listing: FolderListing) => void,
): FolderFollow {
  const held = new Map<string, () => void>();

  const read: ReadFolder = (path) => {
    const source = sourceOf(path);

    if (!held.has(path)) {
      held.set(
        path,
        followRows(source, (listed) => onListing(path, listingOf(listed))),
      );
    }

    return readDrawn(source).then(listingOf, () => listingOf(unlisted));
  };

  const release = () => {
    for (const letGo of held.values()) letGo();
    held.clear();
  };

  return { read, release };
}
