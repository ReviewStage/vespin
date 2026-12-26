import { repositoryOwnerPictureUrl } from "@repo/features/tasks-model";
import type { RepositoryPictures } from "@repo/ui";
import { selectRun, useAppStateSlice } from "./use-app-state.js";

export function useRepositoryPictures(): RepositoryPictures {
  return useAppStateSlice(selectRun)?.fixtureMode === true ? undefined : repositoryOwnerPictureUrl;
}
