import {
  REPOSITORY_PIN_BOUNDS,
  type RepositoryPin,
  type RepositoryPinsWritten,
} from "@repo/features/task-wire";
import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { githubRepository } from "../schemas/github-repository.js";
import { pin } from "../schemas/pin.js";
import { lockAccount } from "./account-store.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";
import { writeReceiptKept } from "./write-receipts.js";

const PinRowSchema = Schema.Struct({
  repository: Schema.String,
  pinnedAt: InstantColumnSchema,
});

const PinKeySchema = Schema.Struct({ userId: Schema.String, repository: Schema.String });

function namedRepository(fullName: string): SQL {
  return sql`lower(${githubRepository.fullName}) = lower(${fullName})`;
}

const findPins = SqlSchema.findAll({
  Request: Schema.String,
  Result: PinRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ repository: githubRepository.fullName, pinnedAt: pin.pinnedAt })
        .from(pin)
        .innerJoin(githubRepository, eq(githubRepository.id, pin.githubRepositoryId))
        .where(eq(pin.userId, userId))
        .orderBy(desc(pin.pinnedAt), asc(githubRepository.fullName)),
    ),
});

const findRepository = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.Number }),
  execute: (repository) =>
    Database.use((db) =>
      db
        .select({ id: githubRepository.id })
        .from(githubRepository)
        .where(namedRepository(repository))
        .orderBy(desc(githubRepository.githubUpdatedAt), desc(githubRepository.id))
        .limit(1),
    ),
});

const insertPin = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    githubRepositoryId: Schema.Number,
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: ({ userId, githubRepositoryId, now }) =>
    Database.use((db) =>
      db
        .insert(pin)
        .values({ userId, githubRepositoryId, pinnedAt: now })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const deletePin = SqlSchema.findAll({
  Request: PinKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, repository }) =>
    Database.use((db) =>
      db
        .delete(pin)
        .where(
          and(
            eq(pin.userId, userId),
            inArray(
              pin.githubRepositoryId,
              queryBuilder
                .select({ id: githubRepository.id })
                .from(githubRepository)
                .where(namedRepository(repository)),
            ),
          ),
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

        if (standing.some((held) => held.repository.toLowerCase() === repository.toLowerCase())) {
          return Option.some({ pins: standing });
        }

        if (standing.length >= REPOSITORY_PIN_BOUNDS.MAX_PINS) return Option.none();
        const registered = yield* findRepository(repository);

        if (Option.isNone(registered)) return Option.none();
        const now = yield* DateTime.nowAsDate;

        return yield* answer(
          yield* insertPin({ userId, githubRepositoryId: registered.value.id, now }),
        );
      }),
    ),
  );
}
