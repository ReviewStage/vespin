import { and, eq, lt } from "drizzle-orm";
import { Context, DateTime, Effect, Option, Ref, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  type StoreFailure,
  WriteReceiptTaken,
} from "../core/query.js";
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

const insertReceipt = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, key: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ key: Schema.String }),
  execute: ({ userId, key, now }) =>
    Database.use((db) =>
      db
        .insert(writeReceipt)
        .values({ userId, key, writtenAt: now })
        .onConflictDoNothing()
        .returning({ key: writeReceipt.key }),
    ),
});

function claimReceipt(
  userId: string,
  key: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    return (yield* insertReceipt({ userId, key, now })).length > 0;
  });
}

function deleteReceipt(
  userId: string,
  key: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .delete(writeReceipt)
        .where(and(eq(writeReceipt.userId, userId), eq(writeReceipt.key, key))),
    ),
  );
}

function pruneReceipts(
  userId: string,
  keptMs: number,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const before = new Date(now.getTime() - keptMs);
    yield* Database.use((db) =>
      db
        .delete(writeReceipt)
        .where(and(eq(writeReceipt.userId, userId), lt(writeReceipt.writtenAt, before))),
    );
  });
}

export function keepWriteReceipt(
  userId: string,
  key: string,
  keptMs: number,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.andThen(claimReceipt(userId, key), pruneReceipts(userId, keptMs));
}

export const RECEIPT_CLAIM = {
  UNCLAIMED: "unclaimed",
  OWN: "own",
  ANOTHERS: "anothers",
} as const;

export type ReceiptClaim = (typeof RECEIPT_CLAIM)[keyof typeof RECEIPT_CLAIM];

export class KeyedWrite extends Context.Service<
  KeyedWrite,
  {
    readonly userId: string;
    readonly key: string;
    readonly keptMs: number;
    readonly claim: Ref.Ref<ReceiptClaim>;
  }
>()("@repo/database/KeyedWrite") {}

export type ReceiptedWrite = <A, E, R>(
  write: Effect.Effect<A, E, R>,
  landed?: (written: A) => boolean,
) => Effect.Effect<A, E | StoreFailure, R | DatabaseServices>;

function claimedThenWritten<A, E, R>(
  { userId, key, keptMs, claim }: KeyedWrite["Service"],
  write: Effect.Effect<A, E, R>,
  landed: (written: A) => boolean,
): Effect.Effect<A, E | StoreFailure, R | DatabaseServices> {
  return Effect.gen(function* () {
    if (!(yield* claimReceipt(userId, key))) {
      yield* Ref.set(claim, RECEIPT_CLAIM.ANOTHERS);

      return yield* new WriteReceiptTaken();
    }

    yield* Ref.set(claim, RECEIPT_CLAIM.OWN);
    const written = yield* write;

    if (landed(written)) {
      yield* pruneReceipts(userId, keptMs);
    } else {
      yield* deleteReceipt(userId, key);
      yield* Ref.set(claim, RECEIPT_CLAIM.UNCLAIMED);
    }

    return written;
  });
}

export const withWriteReceipt: ReceiptedWrite = (write, landed = () => true) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const keyed = Option.getOrUndefined(yield* Effect.serviceOption(KeyedWrite));

    if (keyed === undefined || (yield* Ref.get(keyed.claim)) === RECEIPT_CLAIM.OWN) {
      return yield* client.withTransaction(write);
    }

    return yield* client
      .withTransaction(claimedThenWritten(keyed, write, landed))
      .pipe(
        Effect.onError(() =>
          Ref.update(keyed.claim, (claim) =>
            claim === RECEIPT_CLAIM.OWN ? RECEIPT_CLAIM.UNCLAIMED : claim,
          ),
        ),
      );
  });

export const withWriteReceiptUndone: ReceiptedWrite = (undo, landed = () => true) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const keyed = Option.getOrUndefined(yield* Effect.serviceOption(KeyedWrite));

    if (keyed === undefined || (yield* Ref.get(keyed.claim)) !== RECEIPT_CLAIM.OWN) {
      return yield* client.withTransaction(undo);
    }

    const undone = yield* client.withTransaction(
      Effect.tap(undo, (written) =>
        landed(written) ? deleteReceipt(keyed.userId, keyed.key) : Effect.void,
      ),
    );

    if (landed(undone)) yield* Ref.set(keyed.claim, RECEIPT_CLAIM.UNCLAIMED);

    return undone;
  });
