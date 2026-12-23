import { and, eq, inArray, isNotNull, isNull, lt, type SQL } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { COMMAND_FAMILY, type CommandFamily, command } from "../schemas/command.js";

const FamilySchema = Schema.Literals(Object.values(COMMAND_FAMILY));

export function commandWaiting(family: CommandFamily, narrowed: SQL | undefined): SQL | undefined {
  return and(eq(command.family, family), isNull(command.claimedAt), narrowed);
}

export function commandClaimable(
  family: CommandFamily,
  narrowed: SQL | undefined,
): SQL | undefined {
  const waiting = commandWaiting(family, narrowed);

  return and(
    waiting,
    inArray(
      command.id,
      queryBuilder
        .select({ id: command.id })
        .from(command)
        .where(waiting)
        .for("update", { skipLocked: true }),
    ),
  );
}

export function commandOwned(
  family: CommandFamily,
  { userId, id }: { readonly userId: string; readonly id: string },
): SQL | undefined {
  return and(eq(command.id, id), eq(command.family, family), eq(command.userId, userId));
}

export function commandUnsettled(
  family: CommandFamily,
  key: { readonly userId: string; readonly id: string },
): SQL | undefined {
  return and(commandOwned(family, key), isNotNull(command.claimedAt), isNull(command.settledAt));
}

export const deleteCommand = SqlSchema.void({
  Request: Schema.Struct({ family: FamilySchema, userId: Schema.String, id: Schema.String }),
  execute: ({ family, ...key }) =>
    Database.use((db) => db.delete(command).where(commandOwned(family, key))),
});

export const deleteExpiredCommands = SqlSchema.void({
  Request: Schema.Struct({ family: FamilySchema, userId: Schema.String, before: Schema.Date }),
  execute: ({ family, userId, before }) =>
    Database.use((db) =>
      db
        .delete(command)
        .where(
          and(
            eq(command.family, family),
            eq(command.userId, userId),
            lt(command.createdAt, before),
          ),
        ),
    ),
});
