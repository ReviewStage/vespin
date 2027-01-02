import { MessagesUnreadable, type QueryError, type StoreFailure } from "@repo/database/core/query";
import { RedisFailure } from "@repo/database/core/redis";
import { failureCode, failureDetail, failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Effect, Option, Predicate, Schema } from "effect";
import { databaseErrorCounted } from "../db/database-metrics.js";
import { BlobStoreFailure, logBlobStoreFailure } from "../storage/blob-store.js";

const DATA_EXCEPTION_CLASS = "22";

const CONTENTION_KINDS: ReadonlySet<string> = new Set([
  "SqlError: DeadlockError",
  "SqlError: SerializationError",
  "SqlError: LockTimeoutError",
  "SqlError: StatementTimeoutError",
]);

function isQueryError<Failure>(failure: Failure): failure is Failure & QueryError {
  return (
    Predicate.isTagged(failure, "SqlError") ||
    Predicate.isTagged(failure, "EffectDrizzleQueryError")
  );
}

function isStoreFailure<Failure>(failure: Failure): failure is Failure & StoreFailure {
  return (
    isQueryError(failure) ||
    Schema.isSchemaError(failure) ||
    failure instanceof MessagesUnreadable ||
    failure instanceof RedisFailure
  );
}

const queryErrorReported = (failure: QueryError) =>
  Effect.suspend(() => {
    const kind = failureKind(failure);
    const code = Option.getOrUndefined(failureCode(failure));
    databaseErrorCounted(kind, code);

    return CONTENTION_KINDS.has(kind)
      ? Effect.void
      : reportUnexpected("The database failed a query", { cause: kind, code });
  });

export function logStoreFailure(failure: StoreFailure | BlobStoreFailure): Effect.Effect<void> {
  if (failure instanceof BlobStoreFailure) return logBlobStoreFailure(failure);

  const logged = Effect.logWarning(`Hosted store unavailable: ${storeFailureWords(failure)}`);

  return isQueryError(failure) ? Effect.andThen(logged, queryErrorReported(failure)) : logged;
}

export function logStoreFailureAmong<Failure>(failure: Failure): Effect.Effect<void> {
  return isStoreFailure(failure) || failure instanceof BlobStoreFailure
    ? logStoreFailure(failure)
    : Effect.void;
}

export function storeFailureWords(failure: StoreFailure): string {
  if (failure instanceof MessagesUnreadable) {
    return `${failureKind(failure)} (${failure.refusal} at message ${failure.seq} of conversation ${failure.conversationId})`;
  }

  if (failure instanceof RedisFailure) return failure.message;

  const detail = Option.match(failureDetail(failure), {
    onNone: () => "",
    onSome: (said) => ` (${said})`,
  });

  return `${failureKind(failure)}${detail}`;
}

export function isDataException(failure: StoreFailure): boolean {
  return Option.exists(failureCode(failure), (code) => code.startsWith(DATA_EXCEPTION_CLASS));
}
