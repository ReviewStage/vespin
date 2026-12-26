import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  readTaskHeader,
  type TaskHeader,
  TaskParentRepositoryDiffers,
  TaskParentUnreached,
  type TaskStoreFailure,
} from "@repo/database/models/task-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { sameTreeRepository } from "@repo/features/github-repositories-wire";
import { Effect, Option } from "effect";

export interface TaskParent {
  readonly id: string;
  readonly repository: string | null;
  readonly assigneeId: string | null;
  readonly managerAgentId: string | null;
}

export function treeTakes(
  { repository, homeRepository }: Pick<TaskHeader, "repository" | "homeRepository">,
  asked: string | null,
): boolean {
  return sameTreeRepository(asked, repository) || sameTreeRepository(asked, homeRepository);
}

export const taskParentOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  parentTaskId: string,
  repositoryAsked: string | null | undefined,
): Effect.fn.Return<
  TaskParent,
  TaskParentUnreached | TaskParentRepositoryDiffers | TaskStoreFailure,
  DatabaseServices
> {
  const header = yield* readTaskHeader(db, parentTaskId);

  if (Option.isNone(header) || header.value.workspaceId !== workspaceId) {
    return yield* new TaskParentUnreached();
  }

  const { repository } = header.value;

  if (repositoryAsked !== undefined && !treeTakes(header.value, repositoryAsked)) {
    return yield* new TaskParentRepositoryDiffers({ repository });
  }

  const { assigneeId } = header.value;

  const assignable =
    assigneeId !== null && (yield* isWorkspaceMember(assigneeId, workspaceId)) ? assigneeId : null;

  return {
    id: parentTaskId,
    repository,
    assigneeId: assignable,
    managerAgentId: header.value.managerAgentId,
  };
});
