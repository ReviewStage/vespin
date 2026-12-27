import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { beginTaskWork, readTaskHeader } from "@repo/database/models/task-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { isTaskSettled, TASK_STATUS_ORDER } from "@repo/features/task-wire";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import { archivedWithDoneTask } from "../agents/agent-change.js";

const OPEN_STATUSES = TASK_STATUS_ORDER.filter((status) => !isTaskSettled(status));

function logged<A, R>(what: string, move: Effect.Effect<A, unknown, R>) {
  return move.pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.logWarning(`${what} was not settled: ${failureKind(failure)}`),
    ),
  );
}

export function settleTaskAfterTurn(
  userId: string,
  taskId: string,
  agentId: string,
): Effect.Effect<void, never, DatabaseServices | SandboxRegistry> {
  return logged("a done task's agent archive", archivedWithDoneTask(userId, taskId, agentId));
}

export function reopenTaskForWork(
  userId: string,
  taskId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return logged(
    "a task's reopening",
    Effect.flatMap(memberDb(userId), (db) => beginTaskWork(db, taskId)),
  );
}

export function settledTaskRefusal(
  userId: string,
  taskId: string | null,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  if (taskId === null) return Effect.succeedNone;

  return Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readTaskHeader(db, taskId)),
    (header) =>
      Option.flatMap(header, ({ status }) =>
        isTaskSettled(status)
          ? Option.some(
              `Not sent: that agent's task ${taskId} is ${status}, and a tool never reopens a ` +
                `task. Move it first with ${AGENT_TOOL.UPDATE_TASK} (taskId ${taskId}, status one of ` +
                `${OPEN_STATUSES.join(", ")}), then call again.`,
            )
          : Option.none(),
      ),
  );
}
