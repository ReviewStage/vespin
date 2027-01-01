import { MessagesUnreadable, type StoreFailure } from "@repo/database/core/query";
import { RedisFailure } from "@repo/database/core/redis";
import { failureCode, failureDetail, failureKind } from "@repo/runtime/effect";
import { Effect, Option, Predicate, Schema } from "effect";
import { BlobStoreFailure, logBlobStoreFailure } from "../storage/blob-store.js";

const DATA_EXCEPTION_CLASS = "22";

function isStoreFailure<Failure>(failure: Failure): failure is Failure & StoreFailure {
  return (
    Predicate.isTagged(failure, "SqlError") ||
    Predicate.isTagged(failure, "EffectDrizzleQueryError") ||
    Schema.isSchemaError(failure) ||
    failure instanceof MessagesUnreadable ||
    failure instanceof RedisFailure
  );
}

export function logStoreFailure(failure: StoreFailure | BlobStoreFailure): Effect.Effect<void> {
  if (failure instanceof BlobStoreFailure) return logBlobStoreFailure(failure);

  return Effect.logWarning(`Hosted store unavailable: ${storeFailureWords(failure)}`);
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
