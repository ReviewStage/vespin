import type { WireBoundaryInput } from "@repo/wire";
import type { PersistenceAdapter } from "@tanstack/db-sqlite-persistence-core";
import { Context, Option, Schema } from "effect";
import { type AccountStore, accountStoreOver } from "./account-store.js";
import { type KeptSqliteStore, keptSqliteStore, type SqlitePrimitives } from "./kept-sqlite.js";
import {
  ACCOUNT_CALL,
  type AdapterCall,
  KEPT_STORE_CALL,
  KEPT_WORDS_CALL,
  type KeptStoreAnswer,
  type KeptStoreArgument,
  type KeptStoreFailure,
  type KeptStoreRequest,
  type KeptStoreValue,
  keptStoreRequestSchema,
} from "./kept-sqlite-remote.js";
import { type StorageTelemetry, storageTelemetryIn } from "./storage-telemetry.js";

export interface KeptStoreParentPort {
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly postMessage: (message: KeptStoreAnswer) => void;
}

const decodeRequest = Schema.decodeUnknownOption(keptStoreRequestSchema);

const NOT_OPEN = "the kept collections' database is not open";

const WORDS_NOT_OPEN = "the kept words' database is not open";

const decodeCoded = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

const ACCOUNT_NOT_OPEN = "the account's database is not open";

type ClosingCall = typeof KEPT_STORE_CALL.CLOSE | typeof ACCOUNT_CALL.CLOSE;

type OpenStoreRequest = Exclude<KeptStoreRequest, { readonly call: ClosingCall }>;

function failureOf(cause: unknown): KeptStoreFailure {
  if (!(cause instanceof Error)) return { name: "Error", message: String(cause) };
  const coded = decodeCoded(cause);
  const stack = cause.stack === undefined ? {} : { stack: cause.stack };

  return Option.isSome(coded)
    ? { name: cause.name, message: cause.message, code: coded.value.code, ...stack }
    : { name: cause.name, message: cause.message, ...stack };
}

type AdapterMethod = (...args: readonly KeptStoreArgument[]) => Promise<KeptStoreValue>;

function calledOn(
  adapter: PersistenceAdapter,
  call: AdapterCall,
  args: readonly KeptStoreArgument[],
): Promise<KeptStoreValue> {
  const method = adapter[call];

  if (method === undefined) throw new Error(`the kept store answers no ${call}`);

  // SAFETY: the main process's adapter sends each call the arguments its own PersistenceAdapter method of that name was handed.
  return (method as AdapterMethod).apply(adapter, [...args]);
}

export function serveKeptStore(
  port: KeptStoreParentPort,
  openWith: (file: string, telemetry: StorageTelemetry) => SqlitePrimitives,
  services: Context.Context<never> = Context.empty(),
): void {
  const telemetry = storageTelemetryIn(services);
  const open = (file: string) => openWith(file, telemetry);
  let store: Promise<KeptSqliteStore> | undefined;
  let words: SqlitePrimitives | undefined;

  let account: Promise<AccountStore> | undefined;

  const accountHeld = () => {
    if (account === undefined) throw new Error(ACCOUNT_NOT_OPEN);

    return account;
  };

  const held = () => {
    if (store === undefined) throw new Error(NOT_OPEN);

    return store;
  };

  const wordsHeld = () => {
    if (words === undefined) throw new Error(WORDS_NOT_OPEN);

    return words;
  };

  const wordsClosed = async () => {
    const closing = words;
    words = undefined;
    await closing?.close();
  };

  const accepted = new Set<Promise<void>>();

  const resolvedFor = async (request: OpenStoreRequest): Promise<KeptStoreValue> => {
    switch (request.call) {
      case KEPT_STORE_CALL.OPEN: {
        const [file, budgetBytes] = request.args;

        store ??= keptSqliteStore(open(file), { budgetBytes });
        await store;

        return undefined;
      }

      case ACCOUNT_CALL.OPEN: {
        const [file, budgetBytes] = request.args;

        account ??= accountStoreOver(open(file), { budgetBytes });
        await account;

        return undefined;
      }

      case ACCOUNT_CALL.ALL: {
        const [sql, params, other] = request.args;

        return (await accountHeld()).sql.all(sql, params, other);
      }

      case ACCOUNT_CALL.QUEUE_ROWS: {
        const [other] = request.args;

        return (await accountHeld()).sql.queueRows(other);
      }

      case ACCOUNT_CALL.BATCH: {
        const [statements, other] = request.args;

        await (await accountHeld()).sql.batch(statements, other);

        return undefined;
      }

      case ACCOUNT_CALL.HELD_READS_SWEPT: {
        const [within] = request.args;

        return (await accountHeld()).sql.heldReadsSwept(within);
      }

      case ACCOUNT_CALL.STORE:
        store ??= accountHeld().then((opened) => opened.store());
        await store;

        return undefined;

      case KEPT_STORE_CALL.SIZED:
        return (await held()).sized?.();

      case KEPT_STORE_CALL.SETTLE_CACHE_CLAIMS:
        await (await held()).generations.settleCacheClaims?.();

        return undefined;

      case KEPT_WORDS_CALL.OPEN: {
        const [file] = request.args;

        words ??= open(file);

        return undefined;
      }

      case KEPT_WORDS_CALL.EXEC: {
        const [sql] = request.args;

        await wordsHeld().exec(sql);

        return undefined;
      }

      case KEPT_WORDS_CALL.RUN: {
        const [sql, params] = request.args;

        await wordsHeld().run(sql, params);

        return undefined;
      }

      case KEPT_WORDS_CALL.ALL: {
        const [sql, params] = request.args;

        return wordsHeld().all(sql, params);
      }

      case KEPT_WORDS_CALL.CLOSE:
        await wordsClosed();

        return undefined;

      case KEPT_STORE_CALL.OPENED: {
        const [stored] = request.args;

        await (await held()).opened(stored);

        return undefined;
      }

      default:
        // SAFETY: the request's arguments are those the main process's adapter method of this name was handed.
        return calledOn(
          (await held()).adapterAt(request.version),
          request.call,
          request.args as readonly KeptStoreArgument[],
        );
    }
  };

  const replied = async (id: number, resolve: () => Promise<KeptStoreValue>) => {
    try {
      port.postMessage({ id, value: await resolve() });
    } catch (cause) {
      port.postMessage({ id, failed: failureOf(cause) });
    }
  };

  const closedAfter = (id: number, earlier: readonly Promise<void>[]) => {
    const closing = store;
    store = undefined;

    return replied(id, async () => {
      await Promise.allSettled(earlier);

      await wordsClosed();

      if (account === undefined && closing === undefined) throw new Error(NOT_OPEN);

      await (await closing)?.close();
      await (await account)?.close();

      return undefined;
    });
  };

  port.onMessage((message) => {
    const request = decodeRequest(message);

    if (Option.isNone(request)) return;
    const asked = request.value;

    const answering =
      asked.call === KEPT_STORE_CALL.CLOSE || asked.call === ACCOUNT_CALL.CLOSE
        ? closedAfter(asked.id, [...accepted])
        : replied(asked.id, () => resolvedFor(asked));

    accepted.add(answering);
    void answering.finally(() => accepted.delete(answering));
  });
}
