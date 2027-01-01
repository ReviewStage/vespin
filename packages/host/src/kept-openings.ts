import {
  PRODUCT_EVENT,
  PRODUCT_KEPT_FALLBACK,
  PRODUCT_KEPT_OPEN_FAILURE,
  PRODUCT_KEPT_OPENED,
  type ProductEventPropertiesFor,
  type ProductKeptOpenFailure,
  type RecordProductEvent,
} from "@repo/features/analytics";
import { Context, Effect, Predicate } from "effect";
import { SQLITE_ERROR_CODE, type SqliteErrorCode, sqliteErrorCodeOf } from "./sqlite-error-code.js";

export type KeptOpening = ProductEventPropertiesFor<typeof PRODUCT_EVENT.KEPT_OPEN>;

export type CountKeptOpening = (opening: KeptOpening) => void;

export const KeptOpenings = Context.Reference<CountKeptOpening>("@repo/host/KeptOpenings", {
  defaultValue: () => () => undefined,
});

export const keptOpeningCount =
  (record: RecordProductEvent): CountKeptOpening =>
  (opening) =>
    record(PRODUCT_EVENT.KEPT_OPEN, opening);

const MAX_CAUSES = 8;

const FAILURE_BY_NAME: readonly (readonly [name: string, failure: ProductKeptOpenFailure])[] = [
  ["TimeoutError", PRODUCT_KEPT_OPEN_FAILURE.TIMEOUT],
  ["NoModificationAllowedError", PRODUCT_KEPT_OPEN_FAILURE.LOCK_HELD],
  ["QuotaExceededError", PRODUCT_KEPT_OPEN_FAILURE.QUOTA],
];

const FAILURE_BY_CODE: ReadonlyMap<SqliteErrorCode | undefined, ProductKeptOpenFailure> = new Map([
  [SQLITE_ERROR_CODE.BUSY, PRODUCT_KEPT_OPEN_FAILURE.LOCK_HELD],
  [SQLITE_ERROR_CODE.LOCKED, PRODUCT_KEPT_OPEN_FAILURE.LOCK_HELD],
  [SQLITE_ERROR_CODE.CORRUPT, PRODUCT_KEPT_OPEN_FAILURE.CORRUPT],
  [SQLITE_ERROR_CODE.NOTADB, PRODUCT_KEPT_OPEN_FAILURE.CORRUPT],
  [SQLITE_ERROR_CODE.FULL, PRODUCT_KEPT_OPEN_FAILURE.QUOTA],
]);

function failureNamedIn(cause: unknown): ProductKeptOpenFailure | undefined {
  let current = cause;

  for (let depth = 0; depth < MAX_CAUSES && current !== undefined; depth += 1) {
    const inWorker = Predicate.hasProperty(current, "workerErrorName")
      ? String(current.workerErrorName)
      : "";

    const words = `${inWorker} ${String(current)}`;
    const named = FAILURE_BY_NAME.find(([name]) => words.includes(name));

    if (named !== undefined) return named[1];
    current = Predicate.hasProperty(current, "cause") ? current.cause : undefined;
  }

  return undefined;
}

export function keptOpenFailureOf(cause: unknown): ProductKeptOpenFailure {
  return (
    failureNamedIn(cause) ??
    FAILURE_BY_CODE.get(sqliteErrorCodeOf(cause)) ??
    PRODUCT_KEPT_OPEN_FAILURE.OTHER
  );
}

const counted = (opening: KeptOpening): Effect.Effect<void> =>
  Effect.map(KeptOpenings, (count) => count(opening));

export const keptOpenedCounted = counted({ kept_opened: PRODUCT_KEPT_OPENED.OPENED });

export const keptResetCounted = counted({
  kept_opened: PRODUCT_KEPT_OPENED.FAILED,
  failure_reason: PRODUCT_KEPT_OPEN_FAILURE.CORRUPT,
  fallback: PRODUCT_KEPT_FALLBACK.RESET,
});

export const keptInMemoryCounted = (failure: ProductKeptOpenFailure) =>
  counted({
    kept_opened: PRODUCT_KEPT_OPENED.FAILED,
    failure_reason: failure,
    fallback: PRODUCT_KEPT_FALLBACK.MEMORY,
  });

export const keptUnopenedCounted = (failure: ProductKeptOpenFailure) =>
  counted({ kept_opened: PRODUCT_KEPT_OPENED.FAILED, failure_reason: failure });
