import * as Sentry from "@sentry/effect";
import {
  BlobAccessError,
  BlobNotFoundError,
  BlobRequestAbortedError,
  BlobServiceNotAvailable,
  BlobServiceRateLimited,
  BlobStoreNotFoundError,
  BlobStoreSuspendedError,
} from "@vercel/blob";
import { Cause, Clock, Duration, Effect, Exit, Option } from "effect";
import type { BlobStoreFailure } from "./blob-store.js";

const BLOB_METRIC = {
  DURATION_MILLIS: "app.blob.duration_ms",
  BYTES: "app.blob.bytes",
  ERRORS: "app.blob.errors",
} as const;

export const BLOB_OP = {
  PUT: "put",
  GET: "get",
  DEL: "del",
  PURGE: "purge",
} as const;

export type BlobOp = (typeof BLOB_OP)[keyof typeof BLOB_OP];

const BLOB_ERROR_CODE = {
  UNCONFIGURED: "unconfigured",
  ACCESS_DENIED: "access_denied",
  NOT_FOUND: "not_found",
  STORE_NOT_FOUND: "store_not_found",
  STORE_SUSPENDED: "store_suspended",
  RATE_LIMITED: "rate_limited",
  UNAVAILABLE: "unavailable",
  INTERRUPTED: "interrupted",
  OTHER: "other",
} as const;

type BlobErrorCode = (typeof BLOB_ERROR_CODE)[keyof typeof BLOB_ERROR_CODE];

const SDK_ERROR_CODES = [
  [BlobAccessError, BLOB_ERROR_CODE.ACCESS_DENIED],
  [BlobNotFoundError, BLOB_ERROR_CODE.NOT_FOUND],
  [BlobStoreNotFoundError, BLOB_ERROR_CODE.STORE_NOT_FOUND],
  [BlobStoreSuspendedError, BLOB_ERROR_CODE.STORE_SUSPENDED],
  [BlobServiceRateLimited, BLOB_ERROR_CODE.RATE_LIMITED],
  [BlobServiceNotAvailable, BLOB_ERROR_CODE.UNAVAILABLE],
  [BlobRequestAbortedError, BLOB_ERROR_CODE.INTERRUPTED],
] as const;

function errorCodeOf(cause: Cause.Cause<BlobStoreFailure>): BlobErrorCode {
  if (Cause.hasInterruptsOnly(cause)) return BLOB_ERROR_CODE.INTERRUPTED;
  const failure = Option.getOrUndefined(Cause.findErrorOption(cause));

  if (failure?.reason === "unconfigured") return BLOB_ERROR_CODE.UNCONFIGURED;
  const known = SDK_ERROR_CODES.find(([SdkError]) => failure?.cause instanceof SdkError);

  return known?.[1] ?? BLOB_ERROR_CODE.OTHER;
}

export const blobMeasured = <A, R>(
  op: BlobOp,
  span: string,
  operation: Effect.Effect<A, BlobStoreFailure, R>,
  bytesOf?: (answer: A) => number | undefined,
): Effect.Effect<A, BlobStoreFailure, R> =>
  Effect.flatMap(Clock.monotonicTimeNanos, (began) =>
    Effect.onExit(operation, (exit) =>
      Effect.map(Clock.monotonicTimeNanos, (ended) => {
        Sentry.metrics.distribution(
          BLOB_METRIC.DURATION_MILLIS,
          Duration.toMillis(Duration.nanos(ended - began)),
          { unit: "millisecond", attributes: { op } },
        );

        if (Exit.isFailure(exit)) {
          const code = errorCodeOf(exit.cause);
          Sentry.metrics.count(BLOB_METRIC.ERRORS, 1, { attributes: { op, code } });

          return;
        }

        const bytes = bytesOf?.(exit.value);

        if (bytes !== undefined) {
          Sentry.metrics.distribution(BLOB_METRIC.BYTES, bytes, {
            unit: "byte",
            attributes: { op },
          });
        }
      }),
    ),
  ).pipe(Effect.withSpan(span, { attributes: { op } }));
