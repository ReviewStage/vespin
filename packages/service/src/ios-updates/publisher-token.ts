import { createPublicKey, type KeyObject, verify } from "node:crypto";
import { IOS_UPDATES_PUBLISHER } from "@repo/features/ios-updates-wire";
import { EXCESS_KEYS } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Array as Arr, Clock, Data, Duration, Effect, Option, Result, Schema } from "effect";
import { HttpClient } from "effect/http";
import { jsonOf } from "../http/http-effect.js";

export const PUBLISHER_REFUSAL = {
  MALFORMED: "malformed",
  UNKNOWN_KEY: "unknown-key",
  SIGNATURE: "signature",
  EXPIRED: "expired",
  NOT_YET_VALID: "not-yet-valid",
  ISSUER: "issuer",
  AUDIENCE: "audience",
  REPOSITORY: "repository",
  REF: "ref",
  WORKFLOW: "workflow",
  KEYS_UNAVAILABLE: "keys-unavailable",
} as const;

export type PublisherRefusalReason = (typeof PUBLISHER_REFUSAL)[keyof typeof PUBLISHER_REFUSAL];

export class PublisherRefused extends Data.TaggedError("PublisherRefused")<{
  readonly reason: PublisherRefusalReason;
}> {}

export class PublisherKeysUnavailable extends Data.TaggedError("PublisherKeysUnavailable")<{
  readonly cause?: unknown;
}> {}

export type PublisherKeys<R = never> = (
  keyId: string,
) => Effect.Effect<Option.Option<KeyObject>, PublisherKeysUnavailable, R>;

export interface Publisher {
  readonly repository: string;
  readonly ref: string;
  readonly jobWorkflowRef: string;
  readonly sha: string | undefined;
  readonly runId: string | undefined;
}

const SIGNING_ALGORITHM = "RS256";

const NODE_SIGNING_ALGORITHM = "RSA-SHA256";

const CLOCK_SKEW_SECONDS = 60;

const KEYS_FRESH_FOR = Duration.minutes(10);

const KEYS_REFETCH_AFTER = Duration.minutes(1);

const KEYS_FETCH_TIMEOUT = Duration.seconds(5);

const SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/u;

const DROPPING_EXCESS = { excess: EXCESS_KEYS.DROP } as const;

const HeaderSchema = Schema.Struct({
  alg: Schema.String,
  kid: Schema.String.check(Schema.isNonEmpty()),
});

const ClaimsSchema = Schema.Struct({
  iss: Schema.String,
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  exp: Schema.Number,
  nbf: Schema.optionalKey(Schema.Number),
  repository: Schema.String,
  ref: Schema.String,
  job_workflow_ref: Schema.String,
  sha: Schema.optionalKey(Schema.String),
  run_id: Schema.optionalKey(Schema.String),
});

const KeySchema = Schema.Struct({
  kty: Schema.Literal("RSA"),
  kid: Schema.String,
  n: Schema.String,
  e: Schema.String,
});

const KeySetSchema = Schema.Struct({ keys: Schema.Array(Schema.Unknown) });

type Claims = typeof ClaimsSchema.Type;

export type PublisherKeySet = typeof KeySetSchema.Type;

interface TokenParts {
  readonly header: typeof HeaderSchema.Type;
  readonly claims: Claims;
  readonly signed: Buffer;
  readonly signature: Buffer;
}

interface KeySetCache {
  keys: ReadonlyMap<string, KeyObject>;
  fetchedAt: number;
  attemptedAt: number;
}

function refused(reason: PublisherRefusalReason): PublisherRefused {
  return new PublisherRefused({ reason });
}

function decodedSegment(segment: string): string {
  return Buffer.from(segment, "base64url").toString("utf8");
}

function tokenParts(token: string): Result.Result<TokenParts, PublisherRefused> {
  const segments = token.split(".");
  const [header, payload, signature] = segments;

  if (
    segments.length !== 3 ||
    header === undefined ||
    payload === undefined ||
    signature === undefined ||
    !segments.every((segment) => SEGMENT_PATTERN.test(segment))
  ) {
    return Result.fail(refused(PUBLISHER_REFUSAL.MALFORMED));
  }

  const readHeader = readEither(HeaderSchema, DROPPING_EXCESS)(jsonOf(decodedSegment(header)));
  const readClaims = readEither(ClaimsSchema, DROPPING_EXCESS)(jsonOf(decodedSegment(payload)));

  if (Result.isFailure(readHeader) || Result.isFailure(readClaims)) {
    return Result.fail(refused(PUBLISHER_REFUSAL.MALFORMED));
  }

  return Result.succeed({
    header: readHeader.success,
    claims: readClaims.success,
    signed: Buffer.from(`${header}.${payload}`, "utf8"),
    signature: Buffer.from(signature, "base64url"),
  });
}

function audienceHolds(aud: Claims["aud"]): boolean {
  return Arr.ensure(aud).includes(IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE);
}

function claimsRefusal(claims: Claims, nowSeconds: number): PublisherRefused | undefined {
  if (claims.iss !== IOS_UPDATES_PUBLISHER.OIDC_ISSUER) return refused(PUBLISHER_REFUSAL.ISSUER);

  if (!audienceHolds(claims.aud)) return refused(PUBLISHER_REFUSAL.AUDIENCE);

  if (claims.exp + CLOCK_SKEW_SECONDS <= nowSeconds) return refused(PUBLISHER_REFUSAL.EXPIRED);

  if (claims.nbf !== undefined && claims.nbf - CLOCK_SKEW_SECONDS > nowSeconds) {
    return refused(PUBLISHER_REFUSAL.NOT_YET_VALID);
  }

  if (claims.repository !== IOS_UPDATES_PUBLISHER.REPOSITORY) {
    return refused(PUBLISHER_REFUSAL.REPOSITORY);
  }

  if (claims.ref !== IOS_UPDATES_PUBLISHER.REF) return refused(PUBLISHER_REFUSAL.REF);

  if (claims.job_workflow_ref !== IOS_UPDATES_PUBLISHER.JOB_WORKFLOW_REF) {
    return refused(PUBLISHER_REFUSAL.WORKFLOW);
  }

  return undefined;
}

function publicKeyOf(jwk: typeof KeySchema.Type): Option.Option<KeyObject> {
  const made = Result.try(() =>
    createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" }),
  );

  return Result.isSuccess(made) ? Option.some(made.success) : Option.none();
}

export function publisherKeysOf(keySet: PublisherKeySet): ReadonlyMap<string, KeyObject> {
  const keys = new Map<string, KeyObject>();

  for (const entry of keySet.keys) {
    const jwk = Schema.decodeUnknownOption(KeySchema)(entry);

    if (Option.isNone(jwk)) continue;
    const key = publicKeyOf(jwk.value);

    if (Option.isSome(key)) keys.set(jwk.value.kid, key.value);
  }

  return keys;
}

const fetchedKeySet = Effect.gen(function* () {
  const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);

  return yield* client.get(IOS_UPDATES_PUBLISHER.OIDC_KEYS_URL).pipe(
    Effect.flatMap((response) => response.json),
    Effect.flatMap(Schema.decodeUnknownEffect(KeySetSchema)),
    Effect.scoped,
    Effect.timeout(KEYS_FETCH_TIMEOUT),
    Effect.map(publisherKeysOf),
    Effect.mapError((cause) => new PublisherKeysUnavailable({ cause })),
  );
});

function refreshDue(cache: KeySetCache, keyId: string, now: number): boolean {
  const stale = now - cache.fetchedAt >= Duration.toMillis(KEYS_FRESH_FOR);
  const rested = now - cache.attemptedAt >= Duration.toMillis(KEYS_REFETCH_AFTER);

  return rested && (stale || !cache.keys.has(keyId));
}

const refreshedKeys = /* @__PURE__ */ Effect.fnUntraced(function* (
  cache: KeySetCache,
  now: number,
): Effect.fn.Return<void, never, HttpClient.HttpClient> {
  cache.attemptedAt = now;
  const fetched = yield* Effect.result(fetchedKeySet);

  if (Result.isFailure(fetched)) {
    yield* Effect.logWarning("GitHub's Actions key set could not be fetched");

    return;
  }

  cache.keys = fetched.success;
  cache.fetchedAt = now;
});

export function githubActionsKeys(): PublisherKeys<HttpClient.HttpClient> {
  const cache: KeySetCache = {
    keys: new Map(),
    fetchedAt: Number.NEGATIVE_INFINITY,
    attemptedAt: Number.NEGATIVE_INFINITY,
  };

  return (keyId) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;

      if (refreshDue(cache, keyId, now)) yield* refreshedKeys(cache, now);

      if (cache.fetchedAt === Number.NEGATIVE_INFINITY) {
        return yield* new PublisherKeysUnavailable({});
      }

      return Option.fromUndefinedOr(cache.keys.get(keyId));
    });
}

export const verifyPublisher = /* @__PURE__ */ Effect.fnUntraced(function* <R>(
  token: string,
  keys: PublisherKeys<R>,
): Effect.fn.Return<Publisher, PublisherRefused, R> {
  const parts = tokenParts(token);

  if (Result.isFailure(parts)) return yield* parts.failure;
  const { header, claims, signed, signature } = parts.success;

  if (header.alg !== SIGNING_ALGORITHM) return yield* refused(PUBLISHER_REFUSAL.MALFORMED);

  const key = yield* keys(header.kid).pipe(
    Effect.mapError(() => refused(PUBLISHER_REFUSAL.KEYS_UNAVAILABLE)),
  );

  if (Option.isNone(key)) return yield* refused(PUBLISHER_REFUSAL.UNKNOWN_KEY);

  if (!verify(NODE_SIGNING_ALGORITHM, signed, key.value, signature)) {
    return yield* refused(PUBLISHER_REFUSAL.SIGNATURE);
  }

  const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const refusal = claimsRefusal(claims, nowSeconds);

  if (refusal !== undefined) return yield* refusal;

  return {
    repository: claims.repository,
    ref: claims.ref,
    jobWorkflowRef: claims.job_workflow_ref,
    sha: claims.sha,
    runId: claims.run_id,
  };
});
