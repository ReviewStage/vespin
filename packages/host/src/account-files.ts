import { Effect, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import {
  COLLECTIONS_TABLE,
  cachedLeftIn,
  type EarlierStores,
  fileCopied,
  openAccountDatabase,
  queuesLeftIn,
} from "./account-database.js";
import type { AccountSql } from "./account-sql.js";
import { WORDS_TABLE } from "./kept-words.js";
import {
  ACCOUNT_DATABASE_FILE,
  type AccountDatabaseDriver,
  accountFolder,
  COLLECTIONS_FILE,
  DATABASE_FILE,
  filePlaced,
  folderMade,
  LocalDatabaseFailed,
  WORDS_FILE,
} from "./local-database.js";
import { storageTelemetry } from "./storage-telemetry.js";

const SIDECARS = ["", "-wal", "-shm"] as const;

const DAMAGED = ".damaged";

export const openAccountFile = Effect.fn("host/openAccountFile")(function* (
  driver: AccountDatabaseDriver,
  stateRoot: string,
  accountId: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* accountFolder(stateRoot, accountId);
  const file = path.join(folder, ACCOUNT_DATABASE_FILE);
  const telemetry = yield* storageTelemetry;
  const services = yield* Effect.context<FileSystem.FileSystem>();
  const run = Effect.runPromiseWith(services);
  const placed = Effect.andThen(folderMade(folder), filePlaced(file));

  const whereLeft = async <Answer>(name: string, step: (left: string) => Promise<Answer>) => {
    const left = path.join(folder, name);

    return (await run(fileSystem.exists(left))) ? step(left) : undefined;
  };

  const copied = (name: string, table: string) => (sql: AccountSql) =>
    whereLeft(name, (left) => fileCopied(sql, left, table));

  const earlier: EarlierStores = {
    queues: (sql) => whereLeft(DATABASE_FILE, (left) => queuesLeftIn(sql, left)),
    cached: (sql) => whereLeft(DATABASE_FILE, (left) => cachedLeftIn(sql, left)),
    collections: copied(COLLECTIONS_FILE, COLLECTIONS_TABLE),
    words: copied(WORDS_FILE, WORDS_TABLE),
  };

  const setAside = Effect.gen(function* () {
    for (const sidecar of SIDECARS) {
      const damaged = `${file}${sidecar}`;

      if (yield* fileSystem.exists(damaged))
        yield* fileSystem.rename(damaged, `${file}${DAMAGED}${sidecar}`);
    }
  });

  yield* placed.pipe(Effect.mapError((cause) => new LocalDatabaseFailed({ accountId, cause })));

  const opened = yield* openAccountDatabase(accountId, {
    open: () => driver.open(file, telemetry),
    setAside: () => run(Effect.andThen(setAside, placed)),
    earlier,
  });

  return { ...opened, collectionsLeft: () => whereLeft(COLLECTIONS_FILE, async (left) => left) };
});
