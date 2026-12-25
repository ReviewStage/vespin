import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { adminFavorite } from "@repo/database/schemas/favorite";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

const FavoriteSchema = Schema.Struct({
  adminId: Schema.String,
  userId: Schema.String,
  favorite: Schema.Boolean,
});

const findFavoriteTarget = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) => db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1)),
});

const insertFavorite = SqlSchema.void({
  Request: FavoriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(adminFavorite)
        .values({ adminId: write.adminId, userId: write.userId })
        .onConflictDoNothing(),
    ),
});

const deleteFavorite = SqlSchema.void({
  Request: FavoriteSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .delete(adminFavorite)
        .where(
          and(eq(adminFavorite.adminId, write.adminId), eq(adminFavorite.userId, write.userId)),
        ),
    ),
});

export function writeAdminFavorite(input: {
  adminId: string;
  userId: string;
  favorite: boolean;
}): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const target = yield* findFavoriteTarget(input.userId);

    if (Option.isNone(target)) return false;
    yield* input.favorite ? insertFavorite(input) : deleteFavorite(input);

    return true;
  });
}
