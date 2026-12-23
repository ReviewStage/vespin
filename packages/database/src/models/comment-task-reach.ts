import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { task } from "../schemas/task.js";
import type { TaskStoreEffect } from "./task-store.js";
import { reachableTask } from "./workspace-store.js";

export const lockOpenDescriptionText = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ text: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ text: task.description, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

export const findReachableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId)),
    ),
});

export const REACH = {
  READ: "read",
  WRITE: "write",
} as const;

export type Reach = (typeof REACH)[keyof typeof REACH];

export function taskReached(
  userId: string,
  taskId: string,
  reach: Reach,
): TaskStoreEffect<Option.Option<string>> {
  if (reach === REACH.WRITE) {
    return Effect.map(
      lockOpenDescriptionText({ userId, taskId }),
      Option.map((row) => row.organizationId),
    );
  }

  return Effect.map(
    findReachableTask({ userId, taskId }),
    Option.map((row) => row.organizationId),
  );
}
