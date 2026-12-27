import { type AgentAttachment, agentAttachmentsSchema } from "@repo/features/agent-wire";
import { Option, Schema } from "effect";

const DATABASE = "app.composerDraftFiles";

const VERSION = 1;

const FILES = "files";

const KEY_PATH = ["owner", "place"];

const LATEST_KEY: readonly never[] = [];

const storedEntrySchema = Schema.Struct({
  place: Schema.String,
  alone: Schema.Boolean,
  files: Schema.Array(Schema.Unknown),
});

const decodeEntry = Schema.decodeUnknownOption(storedEntrySchema);

const decodeFiles = Schema.decodeUnknownOption(agentAttachmentsSchema);

export interface KeptDraftFiles {
  readonly place: string;
  readonly alone: boolean;
  readonly files: readonly AgentAttachment[];
}

function keptOf(entry: typeof storedEntrySchema.Type): KeptDraftFiles {
  return {
    place: entry.place,
    alone: entry.alone,
    files: entry.files.flatMap((file) => Option.getOrElse(decodeFiles([file]), () => [])),
  };
}

interface Browser {
  readonly databases: IDBFactory;
  readonly keyRange: typeof IDBKeyRange;
}

function browser(): Browser | undefined {
  try {
    const databases: IDBFactory | undefined = globalThis.indexedDB;
    const keyRange: typeof IDBKeyRange | undefined = globalThis.IDBKeyRange;

    return databases === undefined || keyRange === undefined ? undefined : { databases, keyRange };
  } catch {
    return undefined;
  }
}

function opened(databases: IDBFactory): Promise<IDBDatabase | undefined> {
  return new Promise((resolve) => {
    try {
      const request = databases.open(DATABASE, VERSION);

      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(FILES)) {
          request.result.createObjectStore(FILES, { keyPath: KEY_PATH });
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };

      request.onerror = () => resolve(undefined);
      request.onblocked = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function ownerRange(keyRange: typeof IDBKeyRange, owner: string): IDBKeyRange {
  return keyRange.bound([owner], [owner, LATEST_KEY]);
}

async function inFiles<Read>(
  mode: IDBTransactionMode,
  work: (files: IDBObjectStore, on: Browser) => () => Read,
  none: Read,
): Promise<Read> {
  const on = browser();

  if (on === undefined) return none;
  const database = await opened(on.databases);

  if (database === undefined) return none;

  try {
    return await new Promise<Read>((resolve) => {
      const transaction = database.transaction(FILES, mode);
      const read = work(transaction.objectStore(FILES), on);
      transaction.oncomplete = () => resolve(read());
      transaction.onerror = () => resolve(none);
      transaction.onabort = () => resolve(none);
    });
  } catch {
    return none;
  } finally {
    database.close();
  }
}

function wrote(): true {
  return true;
}

let queue: Promise<void> = Promise.resolve();

function inTurn<Read>(work: () => Promise<Read>): Promise<Read> {
  const turn = queue.then(work, work);
  queue = turn.then(
    () => undefined,
    () => undefined,
  );

  return turn;
}

export function keepDraftFiles(
  owner: string,
  place: string,
  files: readonly AgentAttachment[],
  alone: boolean,
): Promise<boolean> {
  return inTurn(() =>
    inFiles(
      "readwrite",
      (store) => {
        if (files.length === 0) store.delete([owner, place]);
        else store.put({ owner, place, alone, files });

        return wrote;
      },
      false,
    ),
  );
}

export function readDraftFiles(owner: string): Promise<readonly KeptDraftFiles[] | undefined> {
  return inTurn(() =>
    inFiles<readonly KeptDraftFiles[] | undefined>(
      "readonly",
      (store, on) => {
        const request = store.getAll(ownerRange(on.keyRange, owner));

        return () =>
          request.result.flatMap((entry) => Option.toArray(Option.map(decodeEntry(entry), keptOf)));
      },
      undefined,
    ),
  );
}

export function forgetDraftFiles(owner: string): Promise<boolean> {
  return inTurn(() =>
    inFiles(
      "readwrite",
      (store, on) => {
        store.delete(ownerRange(on.keyRange, owner));

        return wrote;
      },
      false,
    ),
  );
}

export function moveDraftFiles(from: string, to: string): Promise<boolean> {
  return inTurn(() =>
    inFiles(
      "readwrite",
      (store, on) => {
        const theirs = store.getAll(ownerRange(on.keyRange, from));
        const ours = store.getAll(ownerRange(on.keyRange, to));

        ours.onsuccess = () => {
          const standing = new Set(
            ours.result
              .flatMap((entry) => Option.toArray(decodeEntry(entry)))
              .map((entry) => entry.place),
          );

          for (const entry of theirs.result.flatMap((each) => Option.toArray(decodeEntry(each)))) {
            if (!standing.has(entry.place)) store.put({ ...entry, owner: to });
          }

          store.delete(ownerRange(on.keyRange, from));
        };

        return wrote;
      },
      false,
    ),
  );
}
