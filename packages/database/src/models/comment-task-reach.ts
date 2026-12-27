import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { task } from "../schemas/task.js";
import type { TaskStoreEffect } from "./task-store.js";

export const lockOpenDescriptionText = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  Result: Schema.Struct({ text: Schema.String, organizationId: Schema.String }),
  execute: ({ db, taskId }) =>
    db
      .selectTasks(
        { text: task.description, organizationId: task.organizationId },
        eq(task.id, taskId),
      )
      .for("update"),
});

export const findReachableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, organizationId: Schema.String }),
  execute: ({ db, taskId }) =>
    db.selectTasks({ id: task.id, organizationId: task.organizationId }, eq(task.id, taskId)),
});

export const REACH = {
  READ: "read",
  WRITE: "write",
} as const;

export type Reach = (typeof REACH)[keyof typeof REACH];

export function taskReached(
  db: MemberDatabase,
  taskId: string,
  reach: Reach,
): TaskStoreEffect<Option.Option<string>> {
  if (reach === REACH.WRITE) {
    return Effect.map(
      lockOpenDescriptionText({ db, taskId }),
      Option.map((row) => row.organizationId),
    );
  }

  return Effect.map(
    findReachableTask({ db, taskId }),
    Option.map((row) => row.organizationId),
  );
}
