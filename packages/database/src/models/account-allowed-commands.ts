import { ALLOWED_COMMAND_BOUNDS } from "@repo/features/allowed-command-wire";
import type { CommandPrefix } from "@repo/wire";
import { and, asc, count, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { accountAllowedCommand } from "../schemas/account-allowed-command.js";
import { InstantColumnSchema } from "./columns.js";

type AllowedCommandEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const ADD_LOCK_SEED = 11;

export const ALLOWED_COMMAND_ADDED = {
  ADDED: "added",
  KEPT: "kept",
  FULL: "full",
} as const;

export type AllowedCommandAdded =
  (typeof ALLOWED_COMMAND_ADDED)[keyof typeof ALLOWED_COMMAND_ADDED];

const AllowedCommandRowSchema = Schema.Struct({
  id: Schema.String,
  prefix: Schema.Array(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
});

export type AllowedCommandRow = typeof AllowedCommandRowSchema.Type;

const ROW_COLUMNS = {
  id: accountAllowedCommand.id,
  prefix: accountAllowedCommand.prefix,
  agentId: accountAllowedCommand.agentId,
  createdAt: accountAllowedCommand.createdAt,
};

const PrefixKeySchema = Schema.Struct({
  userId: Schema.String,
  prefix: Schema.Array(Schema.String),
});

const findOfUser = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: AllowedCommandRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(accountAllowedCommand)
        .where(eq(accountAllowedCommand.userId, userId))
        .orderBy(asc(accountAllowedCommand.createdAt), asc(accountAllowedCommand.id)),
    ),
});

const countOfUser = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: Schema.Struct({ kept: Schema.Number }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({ kept: count() })
        .from(accountAllowedCommand)
        .where(eq(accountAllowedCommand.userId, userId)),
    ),
});

const findPrefix = SqlSchema.findAll({
  Request: PrefixKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, prefix }) =>
    Database.use((db) =>
      db
        .select({ id: accountAllowedCommand.id })
        .from(accountAllowedCommand)
        .where(
          and(
            eq(accountAllowedCommand.userId, userId),
            eq(accountAllowedCommand.prefix, [...prefix]),
          ),
        ),
    ),
});

const insertPrefix = SqlSchema.findAll({
  Request: Schema.Struct({
    ...PrefixKeySchema.fields,
    agentId: Schema.NullOr(Schema.String),
    at: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, prefix, agentId, at }) =>
    Database.use((db) =>
      db
        .insert(accountAllowedCommand)
        .values({ userId, prefix: [...prefix], agentId, createdAt: at })
        .onConflictDoNothing({
          target: [accountAllowedCommand.userId, accountAllowedCommand.prefix],
        })
        .returning({ id: accountAllowedCommand.id }),
    ),
});

const updateOfUser = SqlSchema.void({
  Request: Schema.Struct({
    ...PrefixKeySchema.fields,
    id: Schema.String,
    at: Schema.Date,
  }),
  execute: ({ userId, id, prefix, at }) =>
    Database.use((db) =>
      db
        .update(accountAllowedCommand)
        .set({ prefix: [...prefix], agentId: null, createdAt: at })
        .where(and(eq(accountAllowedCommand.userId, userId), eq(accountAllowedCommand.id, id))),
    ),
});

const deleteOfUser = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(accountAllowedCommand)
        .where(and(eq(accountAllowedCommand.userId, userId), eq(accountAllowedCommand.id, id))),
    ),
});

export function listAllowedCommands(
  userId: string,
): AllowedCommandEffect<readonly AllowedCommandRow[]> {
  return findOfUser({ userId });
}

export function addAllowedCommand(add: {
  readonly userId: string;
  readonly prefix: CommandPrefix;
  readonly agentId: string | null;
  readonly at: Date;
}): AllowedCommandEffect<AllowedCommandAdded> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${add.userId}, ${ADD_LOCK_SEED}))`;
        const [counted] = yield* countOfUser({ userId: add.userId });

        if ((counted?.kept ?? 0) >= ALLOWED_COMMAND_BOUNDS.MAX_COMMANDS) {
          const found = yield* findPrefix({ userId: add.userId, prefix: add.prefix });

          return found.length > 0 ? ALLOWED_COMMAND_ADDED.KEPT : ALLOWED_COMMAND_ADDED.FULL;
        }

        const inserted = yield* insertPrefix(add);

        return inserted.length > 0 ? ALLOWED_COMMAND_ADDED.ADDED : ALLOWED_COMMAND_ADDED.KEPT;
      }),
    ),
  );
}

export function editAllowedCommand(edit: {
  readonly userId: string;
  readonly id: string;
  readonly prefix: CommandPrefix;
  readonly at: Date;
}): AllowedCommandEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${edit.userId}, ${ADD_LOCK_SEED}))`;
        const found = yield* findPrefix({ userId: edit.userId, prefix: edit.prefix });
        const keptElsewhere = found.some((each) => each.id !== edit.id);

        if (keptElsewhere) {
          yield* deleteOfUser({ userId: edit.userId, id: edit.id });

          return;
        }

        yield* updateOfUser(edit);
      }),
    ),
  );
}

export function removeAllowedCommand(userId: string, id: string): AllowedCommandEffect<void> {
  return deleteOfUser({ userId, id });
}
