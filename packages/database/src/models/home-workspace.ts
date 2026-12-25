import { eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { user } from "../schemas/auth.js";
import type { TaskStoreEffect } from "./task-store.js";

const findHomeWorkspace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.NullOr(Schema.String) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: sql<string | null>`home_workspace_of(${user.id})` })
        .from(user)
        .where(eq(user.id, userId)),
    ),
});

export function homeWorkspaceOf(userId: string): TaskStoreEffect<string | undefined> {
  return Effect.map(findHomeWorkspace(userId), (row) =>
    Option.match(row, { onNone: () => undefined, onSome: ({ id }) => id ?? undefined }),
  );
}
