import { eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { user } from "../schemas/auth.js";
import type { TaskStoreEffect } from "./task-store.js";

const findHome = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.NullOr(Schema.String) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: sql<string | null>`home_workspace_of(${user.id})` })
        .from(user)
        .where(eq(user.id, userId)),
    ),
});

export function homeWorkspaceOf(userId: string): TaskStoreEffect<string | undefined> {
  return Effect.map(findHome(userId), (found) =>
    Option.getOrUndefined(Option.flatMap(found, (row) => Option.fromNullishOr(row.organizationId))),
  );
}
