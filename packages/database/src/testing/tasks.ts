import type { Task } from "@repo/features/task-wire";
import { Effect, Option } from "effect";
import type { Database } from "../core/query.js";
import { type MemberDatabase, memberDb } from "../core/scoped-db.js";
import {
  createTaskCommitted,
  deleteTaskCommitted,
  type NewTask,
  type TaskChanges,
  type TaskDeleteGuard,
  type TaskDoneArchive,
  type TaskMoveGuard,
  updateTaskCommitted,
} from "../models/task-store.js";

export function asMember<A, E, R>(
  userId: string,
  use: (db: MemberDatabase) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | Database> {
  return Effect.flatMap(memberDb(userId), use);
}

export const createTask = (userId: string, started: NewTask) =>
  asMember(userId, (db) =>
    Effect.map(createTaskCommitted(db, started), (created): Task => created.task.task),
  );

export const updateTask = <E = never, R = never, RA = never>(
  userId: string,
  taskId: string,
  changes: TaskChanges,
  moveGuard?: TaskMoveGuard<E, R>,
  doneArchive?: TaskDoneArchive<RA>,
) =>
  asMember(userId, (db) =>
    Effect.map(
      updateTaskCommitted(db, taskId, changes, moveGuard, doneArchive),
      Option.map((updated): Task => updated.task),
    ),
  );

export const deleteTask = <R = never>(userId: string, taskId: string, guard?: TaskDeleteGuard<R>) =>
  asMember(userId, (db) => Effect.map(deleteTaskCommitted(db, taskId, guard), Option.isSome));
