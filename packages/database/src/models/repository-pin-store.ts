import {
  REPOSITORY_PIN_BOUNDS,
  type RepositoryPin,
  type RepositoryPinsWritten,
} from "@repo/features/task-wire";
import { and, asc, desc, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { repositoryPin } from "../schemas/repository-pin.js";
import { lockAccount } from "./account-store.js";
import { InstantColumnSchema } from "./columns.js";
import { repositoryIdNamed } from "./repository-ids.js";
import type { TaskStoreEffect } from "./task-store.js";
import { writeReceiptKept } from "./write-receipts.js";

const PinRowSchema = Schema.Struct({
  repository: Schema.String,
  pinnedAt: InstantColumnSchema,
});

const PinKeySchema = Schema.Struct({ userId: Schema.String, repository: Schema.String });

const findPins = SqlSchema.findAll({
  Request: Schema.String,
  Result: PinRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ repository: repositoryPin.repository, pinnedAt: repositoryPin.pinnedAt })
        .from(repositoryPin)
        .where(eq(repositoryPin.userId, userId))
        .orderBy(desc(repositoryPin.pinnedAt), asc(repositoryPin.repository)),
    ),
});

const insertPin = SqlSchema.findAll({
  Request: Schema.Struct({ ...PinKeySchema.fields, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(repositoryPin)
        .values({
          userId: write.userId,
          repository: write.repository,
          repositoryId: repositoryIdNamed(write.repository),
          pinnedAt: write.now,
        })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const deletePin = SqlSchema.findAll({
  Request: PinKeySchema,
  Result: TxidRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(repositoryPin)
        .where(
          and(eq(repositoryPin.userId, key.userId), eq(repositoryPin.repository, key.repository)),
        )
        .returning(TXID_RETURNING),
    ),
});

export function listRepositoryPins(userId: string): TaskStoreEffect<readonly RepositoryPin[]> {
  return Effect.map(findPins(userId), (rows) =>
    rows.map((row) => ({ repository: row.repository, pinnedAt: row.pinnedAt.getTime() })),
  );
}

export function setRepositoryPin(
  userId: string,
  repository: string,
  pinned: boolean,
): TaskStoreEffect<Option.Option<RepositoryPinsWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const account = yield* lockAccount(userId);

        if (Option.isNone(account)) return Option.none();

        const answer = (rows: readonly (typeof TxidRowSchema.Type)[]) =>
          Effect.andThen(
            writeReceiptKept,
            Effect.map(listRepositoryPins(userId), (pins) => {
              const txid = rows[0]?.txid;

              return Option.some(txid === undefined ? { pins } : { pins, txid });
            }),
          );

        if (!pinned) return yield* answer(yield* deletePin({ userId, repository }));
        const standing = yield* listRepositoryPins(userId);

        if (standing.some((pin) => pin.repository === repository)) {
          return Option.some({ pins: standing });
        }

        if (standing.length >= REPOSITORY_PIN_BOUNDS.MAX_PINS) return Option.none();
        const now = yield* DateTime.nowAsDate;

        return yield* answer(yield* insertPin({ userId, repository, now }));
      }),
    ),
  );
}
