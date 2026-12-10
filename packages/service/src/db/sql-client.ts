import { PgClient } from "@effect/sql-pg";
import { databaseOverPgClient } from "@repo/database/core/query";
import { Duration, Effect, Layer } from "effect";
import { Statement } from "effect/sql";
import { databaseUrl, POOL_LIMITS } from "./index.js";
import { watchedPgClient } from "./watched-pg-client.js";

const POOL_CONFIG = {
  maxConnections: POOL_LIMITS.max,
  minConnections: 1,
  idleTimeout: Duration.seconds(60),
  connectTimeout: Duration.millis(POOL_LIMITS.connectionTimeoutMillis),
} as const;

export const webSqlClient = Layer.unwrap(
  Effect.map(databaseUrl, (url) =>
    Layer.merge(
      Layer.provideMerge(
        databaseOverPgClient,
        PgClient.layerFrom(watchedPgClient({ url, ...POOL_CONFIG })),
      ),
      Layer.succeed(Statement.SpanPropagationEnabled, true),
    ),
  ),
);
