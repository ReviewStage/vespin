import { PgClient } from "@effect/sql-pg";
import { databaseOverPgClient } from "@repo/database/core/query";
import { redisFromEnvironment } from "@repo/database/core/redis";
import { Duration, Effect, Layer } from "effect";
import { Statement } from "effect/sql";
import { databaseUrl, POOL_LIMITS } from "./index.js";
import { watchedPgClient } from "./watched-pg-client.js";

const POSTGRES_FIELD_MAX_BYTES = 1024 ** 3;

const POOL_CONFIG = {
  maxConnections: POOL_LIMITS.max,
  minConnections: 1,
  idleTimeout: Duration.seconds(60),
  connectTimeout: Duration.millis(POOL_LIMITS.connectionTimeoutMillis),
  maxMessageSize: POSTGRES_FIELD_MAX_BYTES,
} as const;

export const webPgClient = (connection: Pick<PgClient.PgPoolConfig, "url" | "stream">) =>
  watchedPgClient({ ...connection, ...POOL_CONFIG });

export const webSqlClient = Layer.unwrap(
  Effect.map(databaseUrl, (url) =>
    Layer.mergeAll(
      Layer.provideMerge(databaseOverPgClient, PgClient.layerFrom(webPgClient({ url }))),
      redisFromEnvironment,
      Layer.succeed(Statement.SpanPropagationEnabled, true),
    ),
  ),
);
