import type { RepositoryReadPlace } from "@repo/host/app-state";

export function repositoryReadPlace(
  place:
    | { readonly taskId: string }
    | { readonly workspaceId: string; readonly repository: string },
  repository: string | null,
): RepositoryReadPlace {
  if (!("taskId" in place)) return { workspaceId: place.workspaceId, repository: place.repository };

  return repository === null ? { taskId: place.taskId } : { taskId: place.taskId, repository };
}
