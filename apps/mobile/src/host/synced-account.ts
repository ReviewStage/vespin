import { openAccountDatabase } from "@repo/host/account-database";
import { Effect } from "effect";
import { type AccountSqlite, openAccountSqlite } from "./account-sqlite.js";
import type { OpenDatabaseAsync } from "./expo-connections.js";

const nothingEarlier = async () => undefined;

export const syncedAccountOpened = Effect.fnUntraced(function* (
  openDatabaseAsync: OpenDatabaseAsync,
  file: string,
) {
  let database: AccountSqlite | undefined;

  yield* openAccountDatabase("account-1", {
    open: async () => {
      database = await openAccountSqlite(openDatabaseAsync, file);

      return database;
    },
    setAside: () => Promise.resolve(),
    earlier: {
      queues: nothingEarlier,
      cached: nothingEarlier,
      collections: nothingEarlier,
      words: nothingEarlier,
    },
  });

  if (database === undefined) return yield* Effect.die("the account opened no database");
  const { sql, synced, parking } = database;

  if (parking === undefined) return yield* Effect.die("the account does not park");

  return {
    ...(yield* Effect.promise(synced)),
    sql,
    readNow: sql.readNow,
    park: parking.park,
    resume: parking.resume,
  };
});
