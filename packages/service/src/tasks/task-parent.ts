import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  readTaskHeader,
  TaskParentUnreached,
  type TaskStoreFailure,
} from "@repo/database/models/task-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { Effect, Option } from "effect";

export interface TaskParent {
  readonly id: string;
  readonly assigneeId: string | null;
  readonly managerAgentId: string | null;
}

export const taskParentOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  parentTaskId: string,
): Effect.fn.Return<TaskParent, TaskParentUnreached | TaskStoreFailure, DatabaseServices> {
  const header = yield* readTaskHeader(db, parentTaskId);

  if (Option.isNone(header) || header.value.workspaceId !== workspaceId) {
    return yield* new TaskParentUnreached();
  }

  const { assigneeId } = header.value;

  const assignable =
    assigneeId !== null && (yield* isWorkspaceMember(assigneeId, workspaceId)) ? assigneeId : null;

  return {
    id: parentTaskId,
    assigneeId: assignable,
    managerAgentId: header.value.managerAgentId,
  };
});
