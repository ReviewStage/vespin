import { and, eq, lt } from "drizzle-orm";
import { Context, DateTime, Effect, Option, Ref, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { writeReceipt } from "../schemas/write-receipt.js";

const findReceipt = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, key: Schema.String }),
  Result: Schema.Struct({ key: Schema.String }),
  execute: ({ userId, key }) =>
    Database.use((db) =>
      db
        .select({ key: writeReceipt.key })
        .from(writeReceipt)
        .where(and(eq(writeReceipt.userId, userId), eq(writeReceipt.key, key)))
        .limit(1),
    ),
});

export function writeReceiptStands(
  userId: string,
  key: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findReceipt({ userId, key }), (rows) => rows.length > 0);
}

export function keepWriteReceipt(
  userId: string,
  key: string,
  keptMs: number,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const before = new Date(now.getTime() - keptMs);
    yield* Database.use((db) =>
      db
        .insert(writeReceipt)
        .values({ userId, key, writtenAt: now })
        .onConflictDoNothing({ target: [writeReceipt.userId, writeReceipt.key] }),
    );
    yield* Database.use((db) =>
      db
        .delete(writeReceipt)
        .where(and(eq(writeReceipt.userId, userId), lt(writeReceipt.writtenAt, before))),
    );
  });
}

export class KeyedWrite extends Context.Service<
  KeyedWrite,
  {
    readonly userId: string;
    readonly key: string;
    readonly keptMs: number;
    readonly kept: Ref.Ref<boolean>;
  }
>()("@repo/database/KeyedWrite") {}

export const writeReceiptKept: Effect.Effect<void, StoreFailure, DatabaseServices> = Effect.gen(
  function* () {
    const keyed = yield* Effect.serviceOption(KeyedWrite);

    if (Option.isNone(keyed)) return;
    const { userId, key, keptMs, kept } = keyed.value;

    if (yield* Ref.get(kept)) return;
    const client = yield* SqlClient.SqlClient;

    if (Option.isNone(yield* Effect.serviceOption(client.transactionService))) {
      return yield* Effect.die(
        new Error("writeReceiptKept: a keyed write keeps its receipt inside its own transaction."),
      );
    }

    yield* keepWriteReceipt(userId, key, keptMs);
    yield* Ref.set(kept, true);
  },
);

export const writeReceiptUndone: Effect.Effect<void, StoreFailure, DatabaseServices> = Effect.gen(
  function* () {
    const keyed = yield* Effect.serviceOption(KeyedWrite);

    if (Option.isNone(keyed)) return;
    const { userId, key, kept } = keyed.value;

    if (!(yield* Ref.get(kept))) return;
    const client = yield* SqlClient.SqlClient;

    if (Option.isNone(yield* Effect.serviceOption(client.transactionService))) {
      return yield* Effect.die(
        new Error("writeReceiptUndone: a keyed write gives back its receipt inside its own undo."),
      );
    }

    yield* Database.use((db) =>
      db
        .delete(writeReceipt)
        .where(and(eq(writeReceipt.userId, userId), eq(writeReceipt.key, key))),
    );
    yield* Ref.set(kept, false);
  },
);

export function withWriteReceipt<A, E>(
  write: Effect.Effect<A, E, DatabaseServices>,
  landed: (written: A) => boolean = () => true,
): Effect.Effect<A, E | StoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.tap(write, (written) => (landed(written) ? writeReceiptKept : Effect.void)),
    ),
  );
}
