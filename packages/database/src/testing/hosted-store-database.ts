import { atInstant } from "@repo/wire/testing";
import { type Effect, Layer, ManagedRuntime } from "effect";
import type { DatabaseServices, QueryError } from "../core/query.js";
import { sqlClientOverUrl } from "../core/sql-client.js";
import { openAccount } from "./accounts.js";
import { testRedis } from "./redis.js";
import { openMigratedPglite, sqlClientOverPglite } from "./sql-client.js";
import { cloneStoreTestPostgres, STORE_TEST_DATABASE_ENVIRONMENT } from "./test-postgres.js";

export type HostedStoreTestRun = <A, E>(
  effect: Effect.Effect<A, E, DatabaseServices>,
) => Promise<A>;

interface HostedStoreTestDatabase {
  readonly sql: Layer.Layer<DatabaseServices, QueryError>;
  readonly run: HostedStoreTestRun;
  createUser(): Promise<string>;
  close(): Promise<void>;
}

interface HostedStoreTestDatabaseOptions {
  readonly at?: number;
}

export async function openHostedStoreTestDatabase({
  at,
}: HostedStoreTestDatabaseOptions = {}): Promise<HostedStoreTestDatabase> {
  const connectionString = process.env[STORE_TEST_DATABASE_ENVIRONMENT.URL];
  const opened = connectionString ? await openNodePostgres(connectionString) : await openPglite();
  const runtime = ManagedRuntime.make(opened.sql);

  const run: HostedStoreTestRun = (effect) =>
    runtime.runPromise(at === undefined ? effect : atInstant(at)(effect));

  return {
    sql: opened.sql,
    run,
    createUser: () => run(openAccount),
    async close() {
      await runtime.dispose();
      await opened.close();
    },
  };
}

interface OpenedDatabase {
  readonly sql: Layer.Layer<DatabaseServices, QueryError>;
  close(): Promise<void>;
}

async function openPglite(): Promise<OpenedDatabase> {
  const client = await openMigratedPglite();

  return {
    sql: Layer.merge(sqlClientOverPglite(client), testRedis),
    close: () => client.close(),
  };
}

async function openNodePostgres(connectionString: string): Promise<OpenedDatabase> {
  const clone = await cloneStoreTestPostgres(connectionString);

  return {
    sql: Layer.merge(sqlClientOverUrl(clone.connectionString), testRedis),
    close: () => clone.drop(),
  };
}
