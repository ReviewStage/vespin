import type { WireBoundaryInput } from "@repo/wire";
import type { PersistenceAdapter } from "@tanstack/db-sqlite-persistence-core";
import { Option, Schema } from "effect";
import { type KeptSqliteStore, keptSqliteStore, type SqlitePrimitives } from "./kept-sqlite.js";
import {
  type AdapterCall,
  KEPT_STORE_CALL,
  type KeptStoreAnswer,
  type KeptStoreArgument,
  type KeptStoreFailure,
  type KeptStoreRequest,
  type KeptStoreValue,
  keptStoreRequestSchema,
} from "./kept-sqlite-remote.js";

export interface KeptStoreParentPort {
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly postMessage: (message: KeptStoreAnswer) => void;
}

const decodeRequest = Schema.decodeUnknownOption(keptStoreRequestSchema);

const NOT_OPEN = "the kept collections' database is not open";

const decodeCoded = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

function failureOf(cause: unknown): KeptStoreFailure {
  if (!(cause instanceof Error)) return { name: "Error", message: String(cause) };
  const coded = decodeCoded(cause);

  return Option.isSome(coded)
    ? { name: cause.name, message: cause.message, code: coded.value.code }
    : { name: cause.name, message: cause.message };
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
  open: (file: string) => SqlitePrimitives,
): void {
  let store: Promise<KeptSqliteStore> | undefined;

  const held = () => {
    if (store === undefined) throw new Error(NOT_OPEN);

    return store;
  };

  const resolvedFor = async (request: KeptStoreRequest): Promise<KeptStoreValue> => {
    switch (request.call) {
      case KEPT_STORE_CALL.OPEN: {
        const [file, budgetBytes] = request.args;

        store ??= keptSqliteStore(open(file), budgetBytes);
        await store;

        return undefined;
      }

      case KEPT_STORE_CALL.OPENED: {
        const [name] = request.args;

        await (await held()).opened(name);

        return undefined;
      }

      case KEPT_STORE_CALL.CLOSE: {
        const closing = held();

        store = undefined;
        await (await closing).close();

        return undefined;
      }

      default:
        // SAFETY: the request's arguments are those the main process's adapter method of this name was handed.
        return calledOn(
          (await held()).adapter,
          request.call,
          request.args as readonly KeptStoreArgument[],
        );
    }
  };

  const answered = async (request: KeptStoreRequest) => {
    try {
      port.postMessage({ id: request.id, value: await resolvedFor(request) });
    } catch (cause) {
      port.postMessage({ id: request.id, failed: failureOf(cause) });
    }
  };

  port.onMessage((message) => {
    const request = decodeRequest(message);

    if (Option.isSome(request)) void answered(request.value);
  });
}
