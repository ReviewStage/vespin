import { storedRunsOn } from "@repo/features/account-preferences-live";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import type { TaskRunsOnRequest } from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption } from "../core/rows.js";
import { jsonMerged, UserPreferencesSchema } from "../preferences-json.js";
import { user } from "../schemas/auth.js";

const PickWriteSchema = Schema.Struct({
  userId: Schema.String,
  pick: Schema.Struct({
    runsOnMachine: UserPreferencesSchema.fields.runsOnMachine,
    runsOnDeviceId: UserPreferencesSchema.fields.runsOnDeviceId,
  }),
});

const findPick = findRowOption({
  Request: Schema.String,
  decode: { preferences: UserPreferencesSchema },
  execute: (userId) =>
    Database.use((db) =>
      db.select({ preferences: user.preferences }).from(user).where(eq(user.id, userId)).limit(1),
    ),
});

const mergePick = SqlSchema.void({
  Request: PickWriteSchema,
  execute: ({ userId, pick }) =>
    Database.use((db) =>
      db
        .update(user)
        .set({ preferences: jsonMerged(user.preferences, [], pick) })
        .where(eq(user.id, userId)),
    ),
});

export function readRunsOnPick(
  userId: string,
): Effect.Effect<Option.Option<TaskRunsOnRequest>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findPick(userId),
    Option.flatMap(({ preferences }) => Option.fromUndefinedOr(storedRunsOn(preferences))),
  );
}

export function keepRunsOnPick(
  userId: string,
  pick: TaskRunsOnRequest,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return mergePick({
    userId,
    pick: {
      runsOnMachine: pick.machine,
      runsOnDeviceId: pick.machine === AGENT_MACHINE.DEVICE ? pick.deviceId : null,
    },
  });
}
