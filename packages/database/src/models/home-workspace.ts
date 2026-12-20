import { eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { user } from "../schemas/auth.js";
import type { TaskStoreEffect } from "./task-store.js";

const findHome = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.NullOr(Schema.String) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: sql<string | null>`home_workspace_of(${userId})` })
        .from(user)
        .where(eq(user.id, userId)),
    ),
});

export function homeWorkspaceOf(userId: string): TaskStoreEffect<string | undefined> {
  return Effect.map(findHome(userId), (rows) => rows[0]?.organizationId ?? undefined);
}
