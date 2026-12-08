import type { WireBoundaryInput } from "@repo/wire";
import type { LoadSubsetOptions } from "@tanstack/db";
import {
  type PersistenceAdapter,
  toTransportedLoadSubsetOptions,
} from "@tanstack/db-sqlite-persistence-core";
import { Option, Schema } from "effect";
import type { KeptSqliteStore, SqlitePrimitives, SqliteRow } from "./kept-sqlite.js";
import type { KeptStoreSize } from "./local-database.js";
import type { SpawnAskedProcess } from "./process-asking.js";

export const KEPT_STORE_CALL = {
  OPEN: "open",
  OPENED: "opened",
  SIZED: "sized",
  CLOSE: "close",
  LOAD_SUBSET: "loadSubset",
  LOAD_RESUME_SNAPSHOT: "loadResumeSnapshot",
  APPLY_COMMITTED_TX: "applyCommittedTx",
  ENSURE_INDEX: "ensureIndex",
  MARK_INDEX_REMOVED: "markIndexRemoved",
  LOAD_COLLECTION_METADATA: "loadCollectionMetadata",
  SCAN_ROWS: "scanRows",
  CLAIM_CACHE_GENERATION: "claimCacheGeneration",
  ROTATE_CACHE_GENERATION: "rotateCacheGeneration",
  RELEASE_CACHE_GENERATION_CLAIM: "releaseCacheGenerationClaim",
  RENEW_CACHE_GENERATION_CLAIM: "renewCacheGenerationClaim",
  SETTLE_CACHE_CLAIMS: "settleCacheClaims",
} as const;

export const KEPT_WORDS_CALL = {
  OPEN: "wordsOpen",
  EXEC: "wordsExec",
  ALL: "wordsAll",
  RUN: "wordsRun",
  CLOSE: "wordsClose",
} as const;

type KeptStoreCall = (typeof KEPT_STORE_CALL)[keyof typeof KEPT_STORE_CALL];

export type AdapterCall = Exclude<
  KeptStoreCall,
  | typeof KEPT_STORE_CALL.OPEN
  | typeof KEPT_STORE_CALL.OPENED
  | typeof KEPT_STORE_CALL.SIZED
  | typeof KEPT_STORE_CALL.CLOSE
>;

type AdapterMethods = { readonly [Call in AdapterCall]-?: NonNullable<PersistenceAdapter[Call]> };

export type KeptStoreArgument = Parameters<AdapterMethods[AdapterCall]>[number];

export type KeptStoreValue =
  | Awaited<ReturnType<AdapterMethods[AdapterCall]>>
  | readonly SqliteRow[]
  | KeptStoreSize
  | undefined;

const ADAPTER_CALLS = Object.values(KEPT_STORE_CALL).filter(
  (call): call is AdapterCall =>
    call !== KEPT_STORE_CALL.OPEN &&
    call !== KEPT_STORE_CALL.OPENED &&
    call !== KEPT_STORE_CALL.SIZED &&
    call !== KEPT_STORE_CALL.CLOSE,
);

const wordsParamsSchema = Schema.Array(Schema.Union([Schema.Null, Schema.Number, Schema.String]));

export const keptStoreRequestSchema = Schema.Union([
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals([KEPT_WORDS_CALL.OPEN, KEPT_WORDS_CALL.EXEC]),
    args: Schema.Tuple([Schema.String]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals([KEPT_WORDS_CALL.ALL, KEPT_WORDS_CALL.RUN]),
    args: Schema.Tuple([Schema.String, wordsParamsSchema]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(KEPT_WORDS_CALL.CLOSE),
    args: Schema.Tuple([]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(KEPT_STORE_CALL.OPEN),
    args: Schema.Tuple([Schema.String, Schema.Number]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(KEPT_STORE_CALL.OPENED),
    args: Schema.Tuple([Schema.String]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(KEPT_STORE_CALL.SIZED),
    args: Schema.Tuple([]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(KEPT_STORE_CALL.CLOSE),
    args: Schema.Tuple([]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals(ADAPTER_CALLS),
    args: Schema.Array(Schema.Unknown),
  }),
]);

export type KeptStoreRequest = typeof keptStoreRequestSchema.Type;

const keptStoreFailureSchema = Schema.Struct({
  name: Schema.String,
  message: Schema.String,
  code: Schema.optionalKey(Schema.String),
  stack: Schema.optionalKey(Schema.String),
});

const keptStoreAnswerSchema = Schema.Struct({
  id: Schema.Number,
  value: Schema.optionalKey(Schema.Unknown),
  failed: Schema.optionalKey(keptStoreFailureSchema),
});

export type KeptStoreAnswer = typeof keptStoreAnswerSchema.Type;

export type KeptStoreFailure = typeof keptStoreFailureSchema.Type;

export type SpawnKeptStoreProcess = SpawnAskedProcess<KeptStoreRequest>;

interface Pending {
  readonly resolve: (value: KeptStoreValue) => void;
  readonly reject: (cause: Error) => void;
}

const decodeAnswer = Schema.decodeUnknownOption(keptStoreAnswerSchema);

const UNSIZED = "the kept collections' store answered no size";

const decodeSize = Schema.decodeUnknownOption(
  Schema.Struct({ fileBytes: Schema.Number, evictedKinds: Schema.Number }),
);

function transported(options: LoadSubsetOptions): LoadSubsetOptions {
  // SAFETY: a transported subset is the same request with its signal and subscription left behind and its expressions plain, which the store's adapter reads by their `type`, as a coordinator's leader does.
  return toTransportedLoadSubsetOptions(options) as LoadSubsetOptions;
}

function failureOf({ name, message, code, stack }: KeptStoreFailure): Error {
  return Object.assign(
    new Error(message),
    { name },
    code === undefined ? {} : { code },
    stack === undefined ? {} : { stack },
  );
}

export function portedKeptStore(
  spawn: SpawnKeptStoreProcess,
  file: string,
  budgetBytes: number,
): Promise<KeptSqliteStore> {
  const pending = new Map<number, Pending>();
  let gone: Error | undefined;
  let lastId = 0;

  const answered = (message: WireBoundaryInput) => {
    const answer = decodeAnswer(message);

    if (Option.isNone(answer)) return;
    const { id, value, failed } = answer.value;
    const waiting = pending.get(id);
    pending.delete(id);

    if (failed !== undefined) return waiting?.reject(failureOf(failed));

    // SAFETY: the store's process answers each call with what the same call of the store it holds resolved to.
    waiting?.resolve(value as KeptStoreValue);
  };

  const exited = () => {
    gone = new Error("the kept collections' process exited");

    for (const waiting of pending.values()) waiting.reject(gone);
    pending.clear();
  };

  const child = spawn({ onMessage: answered, onExit: exited });

  const sent = (request: KeptStoreRequest) =>
    new Promise<KeptStoreValue>((resolve, reject) => {
      if (gone !== undefined) return reject(gone);
      pending.set(request.id, { resolve, reject });
      child.send(request);
    });

  const nextId = () => {
    lastId += 1;

    return lastId;
  };

  const asked = <Call extends AdapterCall>(
    call: Call,
    args: Parameters<AdapterMethods[Call]>,
  ): ReturnType<AdapterMethods[Call]> =>
    // SAFETY: the store's process answers an adapter call with what the same method of the adapter it holds resolved to.
    sent({ id: nextId(), call, args }) as ReturnType<AdapterMethods[Call]>;

  const adapter: PersistenceAdapter = {
    supportsSourceProgress: true,
    loadSubset: (target, options, ctx) =>
      asked(KEPT_STORE_CALL.LOAD_SUBSET, [target, transported(options), ctx]),
    loadResumeSnapshot: (target, ctx) => asked(KEPT_STORE_CALL.LOAD_RESUME_SNAPSHOT, [target, ctx]),
    applyCommittedTx: (target, tx) => asked(KEPT_STORE_CALL.APPLY_COMMITTED_TX, [target, tx]),
    ensureIndex: (target, signature, spec, ctx) =>
      asked(KEPT_STORE_CALL.ENSURE_INDEX, [target, signature, spec, ctx]),
    markIndexRemoved: (target, signature, ctx) =>
      asked(KEPT_STORE_CALL.MARK_INDEX_REMOVED, [target, signature, ctx]),
    loadCollectionMetadata: (target, ctx) =>
      asked(KEPT_STORE_CALL.LOAD_COLLECTION_METADATA, [target, ctx]),
    scanRows: (target, options, ctx) => asked(KEPT_STORE_CALL.SCAN_ROWS, [target, options, ctx]),
    claimCacheGeneration: (collectionId) =>
      asked(KEPT_STORE_CALL.CLAIM_CACHE_GENERATION, [collectionId]),
    rotateCacheGeneration: (collectionId, claimId, resetMetadata, expectedStorageCollectionId) =>
      asked(KEPT_STORE_CALL.ROTATE_CACHE_GENERATION, [
        collectionId,
        claimId,
        resetMetadata,
        expectedStorageCollectionId,
      ]),
    releaseCacheGenerationClaim: (claimId) =>
      asked(KEPT_STORE_CALL.RELEASE_CACHE_GENERATION_CLAIM, [claimId]),
    renewCacheGenerationClaim: (storageCollectionId, claimId) =>
      asked(KEPT_STORE_CALL.RENEW_CACHE_GENERATION_CLAIM, [storageCollectionId, claimId]),
    settleCacheClaims: () => asked(KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS, []),
  };

  const wordsSaid = async (
    call: (typeof KEPT_WORDS_CALL)[keyof typeof KEPT_WORDS_CALL],
    args: KeptStoreRequest["args"],
  ) => {
    // SAFETY: each words call's arguments are the tuple the request schema declares for that call.
    await sent({ id: nextId(), call, args } as KeptStoreRequest);
  };

  const words = async (wordsFile: string): Promise<SqlitePrimitives> => {
    await wordsSaid(KEPT_WORDS_CALL.OPEN, [wordsFile]);

    return {
      exec: (sql) => wordsSaid(KEPT_WORDS_CALL.EXEC, [sql]),
      run: (sql, params) => wordsSaid(KEPT_WORDS_CALL.RUN, [sql, [...params]]),
      all: (sql, params) =>
        // SAFETY: the store's process answers a words read with the rows its words database read.
        sent({ id: nextId(), call: KEPT_WORDS_CALL.ALL, args: [sql, [...params]] }) as Promise<
          readonly SqliteRow[]
        >,
      close: () => wordsSaid(KEPT_WORDS_CALL.CLOSE, []),
    };
  };

  const sized = async (): Promise<KeptStoreSize> => {
    const size = decodeSize(await sent({ id: nextId(), call: KEPT_STORE_CALL.SIZED, args: [] }));

    if (Option.isNone(size)) throw new Error(UNSIZED);

    return size.value;
  };

  const store: KeptSqliteStore = {
    adapter,
    sized,
    words,
    opened: async (name) => {
      await sent({ id: nextId(), call: KEPT_STORE_CALL.OPENED, args: [name] });
    },
    close: async () => {
      await sent({ id: nextId(), call: KEPT_STORE_CALL.CLOSE, args: [] }).catch(() => undefined);
      child.kill();
    },
  };

  return sent({ id: nextId(), call: KEPT_STORE_CALL.OPEN, args: [file, budgetBytes] }).then(
    () => store,
    (cause: unknown) => {
      child.kill();
      throw cause;
    },
  );
}
