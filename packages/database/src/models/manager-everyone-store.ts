import { eq } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { managerEveryone } from "../schemas/manager-everyone.js";

export const openToEveryone = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) =>
      db.insert(managerEveryone).values({ agentId: managerId }).onConflictDoNothing(),
    ),
});

export const closeToEveryone = SqlSchema.void({
  Request: Schema.String,
  execute: (managerId) =>
    Database.use((db) => db.delete(managerEveryone).where(eq(managerEveryone.agentId, managerId))),
});
