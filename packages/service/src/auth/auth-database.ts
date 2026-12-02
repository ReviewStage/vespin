import { type DB, drizzleAdapter } from "@better-auth/drizzle-adapter";
import * as schema from "@repo/database/schemas/auth";
import { drizzle, type NodePgClient } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient } from "pg";
import { getPool } from "../db/index.js";

export function authDatabaseAdapter(database: DB) {
  return drizzleAdapter(database, { provider: "pg", schema });
}

class LazyPool {
  query(...args: Parameters<Pool["query"]>): ReturnType<Pool["query"]> {
    return getPool().query(...args);
  }

  connect(): Promise<PoolClient> {
    return getPool().connect();
  }
}

// SAFETY: Drizzle's node-postgres session reaches a pool only through `query`, `connect`, and the
// constructor name check above; `LazyPool` answers all three, and every other `pg.Pool` member the
// type names is never called on it.
const lazyPool = new LazyPool() as NodePgClient;

export const authDatabase = drizzle({ client: lazyPool });
