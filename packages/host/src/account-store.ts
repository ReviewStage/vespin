import { type AccountSql, accountSqlOver, type Holding, inOneTurn } from "./account-sql.js";
import {
  databaseMade,
  type KeptSqliteSizes,
  type KeptSqliteStore,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
} from "./kept-sqlite.js";
import type { AccountDatabase } from "./local-database.js";

export interface AccountStore {
  readonly sql: AccountSql;
  readonly store: () => Promise<KeptSqliteStore>;
  readonly close: () => Promise<void>;
}

export async function accountStoreOver(
  primitives: SqlitePrimitives,
  sizes: KeptSqliteSizes,
  holding: Holding = inOneTurn(primitives),
  sqlHolding: Holding = holding,
): Promise<AccountStore> {
  try {
    await sqlHolding((held) => databaseMade(held, sizes));
  } catch (cause) {
    await primitives.close().catch(() => undefined);
    throw cause;
  }

  let store: Promise<KeptSqliteStore> | undefined;

  return {
    sql: accountSqlOver(sqlHolding),
    store: () => {
      store ??= keptSqliteStore(
        { ...primitives, held: holding, close: () => Promise.resolve() },
        sizes,
      );

      return store;
    },
    close: primitives.close,
  };
}

export function accountDatabaseOf({ sql, store, close }: AccountStore): AccountDatabase {
  return { sql, collections: async () => keptCollectionsOver(await store()), close };
}
