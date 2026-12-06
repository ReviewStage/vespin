import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import type { QueryClient } from "@tanstack/react-query";
import type { FolderListing, ReadFolder } from "../file-tree/contract.js";
import { followFolder, readFolderDrawn, type repositoryFolderQuery } from "../live-reads.js";
import { listingOf } from "./folder-listings.js";

type FolderQuery = (path: string) => ReturnType<typeof repositoryFolderQuery>;

export interface FolderFollow {
  readonly read: ReadFolder;
  readonly release: () => void;
}

export type FollowFolders = (
  onListing: (path: string, listing: FolderListing) => void,
) => FolderFollow;

export function followFolders(
  client: QueryClient,
  queryOf: FolderQuery,
  unlisted: TasksTreeAnswer,
  onListing: (path: string, listing: FolderListing) => void,
): FolderFollow {
  const held = new Map<string, () => void>();

  const read: ReadFolder = (path) => {
    const query = queryOf(path);

    if (!held.has(path)) {
      held.set(
        path,
        followFolder(client, query, (listed) => onListing(path, listingOf(listed))),
      );
    }

    return readFolderDrawn(client, query).then(listingOf, () => listingOf(unlisted));
  };

  const release = () => {
    for (const letGo of held.values()) letGo();
    held.clear();
  };

  return { read, release };
}
