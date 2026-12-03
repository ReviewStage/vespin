/**
 * folder-follow.ts -- a file tree's folders listed from what the host holds of them and followed while the tree stands, so a listing kept from an earlier launch draws at once and a live answer lands in place.
 *
 * Behind Instant surfaces, the host keeps each folder's last listing on the
 * account's disk (`@repo/host`'s `repository-file-reads.ts`). A tree lists a
 * folder through `read`, which answers the listing the host holds at once,
 * a kept one included, and holds the folder from then on, its follow open,
 * so the host asks it again as a window comes forward; each answer that
 * changes it is handed on (`onListing`), which the tree lays over the rows
 * it drew by path (`FileTreeHandle.listed`). Every folder is let go as the
 * tree is.
 */

import type { TasksTreeAnswer } from "@repo/features/tasks-view";
import type { QueryClient } from "@tanstack/react-query";
import type { FolderListing, ReadFolder } from "../file-tree/contract.js";
import { followFolder, readFolderDrawn, type repositoryFolderQuery } from "../live-reads.js";
import { listingOf } from "./folder-listings.js";

/** One folder's held read, by its path from the root. */
type FolderQuery = (path: string) => ReturnType<typeof repositoryFolderQuery>;

/** The folders a tree lists, each followed from its first listing until the tree is let go. */
export interface FolderFollow {
  readonly read: ReadFolder;
  readonly release: () => void;
}

/** Folders listed and followed for one tree, each live answer told to `onListing`. */
export type FollowFolders = (
  onListing: (path: string, listing: FolderListing) => void,
) => FolderFollow;

/**
 * The folders of one tree, each read as `queryOf` names it and followed
 * from its first listing, a listing that could not be read answering
 * `unlisted`.
 */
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
