import type { WireBoundaryInput } from "@repo/wire";
import type { LoadSubsetOptions } from "@tanstack/db";
import {
  type PersistenceAdapter,
  toTransportedLoadSubsetOptions,
} from "@tanstack/db-sqlite-persistence-core";
import { Array as Arr, Option, Schema } from "effect";
import type { AccountStore } from "./account-store.js";
import type { HeldSwept } from "./held-read-sweep.js";
import {
  GENERATIONS_VERSION,
  type KeptSqliteStore,
  type SqlitePrimitives,
  type SqliteRow,
} from "./kept-sqlite.js";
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

export const ACCOUNT_CALL = {
  OPEN: "accountOpen",
  ALL: "accountAll",
  QUEUE_ROWS: "accountQueueRows",
  BATCH: "accountBatch",
  HELD_READS_SWEPT: "accountHeldReadsSwept",
  STORE: "accountStore",
  CLOSE: "accountClose",
} as const;

type KeptStoreCall = (typeof KEPT_STORE_CALL)[keyof typeof KEPT_STORE_CALL];

export type AdapterCall = Exclude<
  KeptStoreCall,
  | typeof KEPT_STORE_CALL.OPEN
  | typeof KEPT_STORE_CALL.OPENED
  | typeof KEPT_STORE_CALL.SIZED
  | typeof KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS
  | typeof KEPT_STORE_CALL.CLOSE
>;

type AdapterMethods = { readonly [Call in AdapterCall]-?: NonNullable<PersistenceAdapter[Call]> };

export type KeptStoreArgument = Parameters<AdapterMethods[AdapterCall]>[number];

export type KeptStoreValue =
  | Awaited<ReturnType<AdapterMethods[AdapterCall]>>
  | readonly SqliteRow[]
  | readonly (readonly SqliteRow[])[]
  | KeptStoreSize
  | HeldSwept
  | undefined;

const ADAPTER_CALLS = Object.values(KEPT_STORE_CALL).filter(
  (call): call is AdapterCall =>
    call !== KEPT_STORE_CALL.OPEN &&
    call !== KEPT_STORE_CALL.OPENED &&
    call !== KEPT_STORE_CALL.SIZED &&
    call !== KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS &&
    call !== KEPT_STORE_CALL.CLOSE,
);

const storedKindSchema = Schema.Struct({
  name: Schema.String,
  version: Schema.Number,
  readsFrom: Schema.optionalKey(Schema.Number),
});

const sqliteParamsSchema = Schema.Array(Schema.Union([Schema.Null, Schema.Number, Schema.String]));

const KEY_SET_STATUS = {
  UNKNOWN: "unknown",
  CONSISTENT: "consistent",
  INCOMPATIBLE: "incompatible",
} as const;

const otherSchema = Schema.UndefinedOr(Schema.String);

const heldSweptSchema: Schema.Codec<HeldSwept> = Schema.Struct({
  milliseconds: Schema.Number,
  characters: Schema.Number,
  evicted: Schema.Number,
});

const statementSchema = Schema.Struct({
  sql: Schema.String,
  params: Schema.optionalKey(sqliteParamsSchema),
});

export const keptStoreRequestSchema = Schema.Union([
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.OPEN),
    args: Schema.Tuple([Schema.String, Schema.Number]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.ALL),
    args: Schema.Tuple([Schema.String, sqliteParamsSchema, otherSchema]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.QUEUE_ROWS),
    args: Schema.Tuple([Schema.String]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.BATCH),
    args: Schema.Tuple([Schema.Array(statementSchema), otherSchema]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.HELD_READS_SWEPT),
    args: Schema.Tuple([Schema.Number]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.STORE),
    args: Schema.Tuple([]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literal(ACCOUNT_CALL.CLOSE),
    args: Schema.Tuple([]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals([KEPT_WORDS_CALL.OPEN, KEPT_WORDS_CALL.EXEC]),
    args: Schema.Tuple([Schema.String]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals([KEPT_WORDS_CALL.ALL, KEPT_WORDS_CALL.RUN]),
    args: Schema.Tuple([Schema.String, sqliteParamsSchema]),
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
    args: Schema.Tuple([storedKindSchema]),
  }),
  Schema.Struct({
    id: Schema.Number,
    call: Schema.Literals([KEPT_STORE_CALL.SIZED, KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS]),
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
    version: Schema.Number,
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
  readonly settle: (answer: KeptStoreAnswer) => void;
  readonly reject: (cause: Error) => void;
}

const decodeAnswer = Schema.decodeUnknownOption(keptStoreAnswerSchema);

type KeptRows = Awaited<ReturnType<AdapterMethods[typeof KEPT_STORE_CALL.LOAD_SUBSET]>>;

const keptRowsAnswerSchema = Schema.declare((value): value is KeptRows => Arr.isArray(value));

const collectionMetadataSchema = Schema.mutable(
  Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.Unknown })),
);

const cacheGenerationClaimSchema = Schema.Struct({
  storageCollectionId: Schema.String,
  claimId: Schema.String,
  expiresAtMs: Schema.optionalKey(Schema.Number),
});

const ADAPTER_ANSWER = {
  [KEPT_STORE_CALL.LOAD_SUBSET]: keptRowsAnswerSchema,
  [KEPT_STORE_CALL.LOAD_RESUME_SNAPSHOT]: Schema.Struct({
    rows: keptRowsAnswerSchema,
    keySet: Schema.optionalKey(
      Schema.Struct({ status: Schema.Literals(Object.values(KEY_SET_STATUS)) }),
    ),
    sourceProgressCompatible: Schema.optionalKey(Schema.Boolean),
    collectionMetadata: collectionMetadataSchema,
    latestTerm: Schema.Number,
    latestSeq: Schema.Number,
    latestRowVersion: Schema.Number,
    resetEpoch: Schema.Number,
  }),
  [KEPT_STORE_CALL.APPLY_COMMITTED_TX]: Schema.Void,
  [KEPT_STORE_CALL.ENSURE_INDEX]: Schema.Void,
  [KEPT_STORE_CALL.MARK_INDEX_REMOVED]: Schema.Void,
  [KEPT_STORE_CALL.LOAD_COLLECTION_METADATA]: collectionMetadataSchema,
  [KEPT_STORE_CALL.SCAN_ROWS]: keptRowsAnswerSchema,
  [KEPT_STORE_CALL.CLAIM_CACHE_GENERATION]: cacheGenerationClaimSchema,
  [KEPT_STORE_CALL.ROTATE_CACHE_GENERATION]: cacheGenerationClaimSchema,
  [KEPT_STORE_CALL.RELEASE_CACHE_GENERATION_CLAIM]: Schema.Void,
  [KEPT_STORE_CALL.RENEW_CACHE_GENERATION_CLAIM]: Schema.UndefinedOr(Schema.Number),
} as const satisfies {
  readonly [Call in AdapterCall]: Schema.Schema<Awaited<ReturnType<AdapterMethods[Call]>>>;
};

const sqliteRowsSchema = Schema.Array(
  Schema.Record(Schema.String, Schema.Union([Schema.Null, Schema.Number, Schema.String])),
);

const sizeSchema = Schema.Struct({ fileBytes: Schema.Number, evictedKinds: Schema.Number });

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

interface KeptStorePort {
  readonly sent: <Value>(request: KeptStoreRequest, schema: Schema.Schema<Value>) => Promise<Value>;
  readonly nextId: () => number;
  readonly kill: () => void;
}

function keptStorePort(spawn: SpawnKeptStoreProcess): KeptStorePort {
  const pending = new Map<number, Pending>();
  let gone: Error | undefined;
  let lastId = 0;

  const answered = (message: WireBoundaryInput) => {
    const answer = decodeAnswer(message);

    if (Option.isNone(answer)) return;
    const { id } = answer.value;
    const waiting = pending.get(id);
    pending.delete(id);
    waiting?.settle(answer.value);
  };

  const exited = () => {
    gone = new Error("the kept collections' process exited");

    for (const waiting of pending.values()) waiting.reject(gone);
    pending.clear();
  };

  const child = spawn({ onMessage: answered, onExit: exited });

  const sent = <Value>(request: KeptStoreRequest, schema: Schema.Schema<Value>) =>
    new Promise<Value>((resolve, reject) => {
      if (gone !== undefined) return reject(gone);

      const settle = ({ value, failed }: KeptStoreAnswer) => {
        if (failed !== undefined) return reject(failureOf(failed));

        if (!Schema.is(schema)(value))
          return reject(new Error(`the kept collections' store misanswered ${request.call}`));
        resolve(value);
      };

      pending.set(request.id, { settle, reject });
      child.send(request);
    });

  const nextId = () => {
    lastId += 1;

    return lastId;
  };

  return { sent, nextId, kill: () => child.kill() };
}

function storeAsked({ sent, nextId }: KeptStorePort): Omit<KeptSqliteStore, "close"> {
  const adapterAt = (version: number): PersistenceAdapter => {
    const asked = <Call extends AdapterCall>(call: Call, args: Parameters<AdapterMethods[Call]>) =>
      sent<(typeof ADAPTER_ANSWER)[Call]["Type"]>(
        { id: nextId(), call, version, args },
        ADAPTER_ANSWER[call],
      );

    return {
      supportsSourceProgress: true,
      loadSubset: (target, options, ctx) =>
        asked(KEPT_STORE_CALL.LOAD_SUBSET, [target, transported(options), ctx]),
      loadResumeSnapshot: (target, ctx) =>
        asked(KEPT_STORE_CALL.LOAD_RESUME_SNAPSHOT, [target, ctx]),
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
    };
  };

  return {
    adapterAt,
    generations: {
      ...adapterAt(GENERATIONS_VERSION),
      settleCacheClaims: () =>
        sent({ id: nextId(), call: KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS, args: [] }, Schema.Void),
    },
    sized: () => sent({ id: nextId(), call: KEPT_STORE_CALL.SIZED, args: [] }, sizeSchema),
    opened: (stored) =>
      sent({ id: nextId(), call: KEPT_STORE_CALL.OPENED, args: [stored] }, Schema.Void),
  };
}

export function portedKeptStore(
  spawn: SpawnKeptStoreProcess,
  file: string,
  budgetBytes: number,
): Promise<KeptSqliteStore> {
  const port = keptStorePort(spawn);
  const { sent, nextId, kill } = port;

  const wordsSaid = async (
    call: (typeof KEPT_WORDS_CALL)[keyof typeof KEPT_WORDS_CALL],
    args: KeptStoreRequest["args"],
  ) => {
    // SAFETY: each words call's arguments are the tuple the request schema declares for that call.
    await sent({ id: nextId(), call, args } as KeptStoreRequest, Schema.Void);
  };

  const words = async (wordsFile: string): Promise<SqlitePrimitives> => {
    await wordsSaid(KEPT_WORDS_CALL.OPEN, [wordsFile]);

    return {
      exec: (sql) => wordsSaid(KEPT_WORDS_CALL.EXEC, [sql]),
      run: (sql, params) => wordsSaid(KEPT_WORDS_CALL.RUN, [sql, [...params]]),
      all: (sql, params) =>
        sent(
          { id: nextId(), call: KEPT_WORDS_CALL.ALL, args: [sql, [...params]] },
          sqliteRowsSchema,
        ),
      close: () => wordsSaid(KEPT_WORDS_CALL.CLOSE, []),
    };
  };

  const store: KeptSqliteStore = {
    ...storeAsked(port),
    words,
    close: async () => {
      await sent({ id: nextId(), call: KEPT_STORE_CALL.CLOSE, args: [] }, Schema.Void).catch(
        () => undefined,
      );
      kill();
    },
  };

  return sent(
    { id: nextId(), call: KEPT_STORE_CALL.OPEN, args: [file, budgetBytes] },
    Schema.Void,
  ).then(
    () => store,
    (cause: unknown) => {
      kill();
      throw cause;
    },
  );
}

export async function portedAccountStore(
  spawn: SpawnKeptStoreProcess,
  file: string,
  budgetBytes: number,
): Promise<AccountStore> {
  const port = keptStorePort(spawn);
  const { sent, nextId, kill } = port;

  try {
    await sent({ id: nextId(), call: ACCOUNT_CALL.OPEN, args: [file, budgetBytes] }, Schema.Void);
  } catch (cause) {
    kill();
    throw cause;
  }

  return {
    sql: {
      all: (sql, params = [], other) =>
        sent(
          { id: nextId(), call: ACCOUNT_CALL.ALL, args: [sql, params, other] },
          sqliteRowsSchema,
        ),
      queueRows: (other) =>
        sent(
          { id: nextId(), call: ACCOUNT_CALL.QUEUE_ROWS, args: [other] },
          Schema.Array(sqliteRowsSchema),
        ),
      batch: (statements, other) =>
        sent({ id: nextId(), call: ACCOUNT_CALL.BATCH, args: [statements, other] }, Schema.Void),
      heldReadsSwept: (within) =>
        sent(
          { id: nextId(), call: ACCOUNT_CALL.HELD_READS_SWEPT, args: [within] },
          heldSweptSchema,
        ),
    },
    store: async () => {
      await sent({ id: nextId(), call: ACCOUNT_CALL.STORE, args: [] }, Schema.Void);

      return { ...storeAsked(port), close: () => Promise.resolve() };
    },
    close: async () => {
      await sent({ id: nextId(), call: ACCOUNT_CALL.CLOSE, args: [] }, Schema.Void).catch(
        () => undefined,
      );
      kill();
    },
  };
}
