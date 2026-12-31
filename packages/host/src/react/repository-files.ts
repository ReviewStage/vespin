import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import {
  AT_HEAD,
  type RepositoryReadPlace,
  repositoryPlaceIds,
  repositoryPlaceIn,
} from "../app-state.js";
import { liveReadQuery } from "./live-read-query.js";

export function repositoryFileQuery(place: RepositoryReadPlace, path: string, ref?: string) {
  return liveReadQuery(LIVE_READ.REPOSITORY_FILE, {
    ids: [...repositoryPlaceIds(place), ref ?? AT_HEAD, path],
    follow: {
      kind: ACT_KIND.TASKS_FILE_FOLLOW,
      retry: ACT_KIND.TASKS_FILE_RETRY,
      key: { ...repositoryPlaceIn(place), path, ...(ref !== undefined && { ref }) },
    },
  });
}

export function repositoryFolderQuery(place: RepositoryReadPlace, path: string) {
  return liveReadQuery(LIVE_READ.REPOSITORY_FOLDER, {
    ids: [...repositoryPlaceIds(place), path],
    follow: {
      kind: ACT_KIND.TASKS_FOLDER_FOLLOW,
      retry: ACT_KIND.TASKS_FOLDER_RETRY,
      key: { ...repositoryPlaceIn(place), path },
    },
  });
}

export function repositoryPathsQuery(
  place: RepositoryReadPlace | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_PATHS,
    place === undefined
      ? undefined
      : {
          ids: repositoryPlaceIds(place),
          follow: {
            kind: ACT_KIND.TASKS_PATHS_FOLLOW,
            retry: ACT_KIND.TASKS_PATHS_RETRY,
            key: repositoryPlaceIn(place),
          },
          ...(rests && { rests }),
        },
  );
}
