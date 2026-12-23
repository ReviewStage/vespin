import { pathToFileURL } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import {
  MIGRATIONS_FOLDER,
  ONLINE_TABLE_LIMIT_BYTES,
  runWebMigrations,
} from "@repo/database/core/migrator";
import { waitingOutNeonComputeLimit } from "@repo/database/core/neon-compute-limit";
import {
  PREVIEW_FORK_ENVIRONMENT,
  recordProductionDatabase,
  scrubForkedPreviewDatabase,
} from "@repo/database/core/preview-fork-scrub";
import { databaseOverPgClient } from "@repo/database/core/query";
import { keepPartitions } from "@repo/database/models/partitions";
import { Clock, Config, Effect, Layer, Redacted } from "effect";

export const migrationConnectionString = Config.Redacted("DATABASE_URL_UNPOOLED");

const PREVIEW_DEPLOYMENT = "preview";

const migrateConfiguredDatabase = Effect.gen(function* () {
  const preview = process.env[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT] === PREVIEW_DEPLOYMENT;
  const url = yield* migrationConnectionString;
  const client = PgClient.layerFrom(PgClient.makeClient({ url }));

  const applied = yield* waitingOutNeonComputeLimit(
    runWebMigrations(
      MIGRATIONS_FOLDER,
      preview ? ONLINE_TABLE_LIMIT_BYTES.PREVIEW : ONLINE_TABLE_LIMIT_BYTES.PRODUCTION,
    ).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo(`Applied ${applied.length} migrations`, applied);

  const kept = yield* waitingOutNeonComputeLimit(
    Effect.flatMap(Clock.currentTimeMillis, (now) => keepPartitions(now)).pipe(
      Effect.provide(Layer.provideMerge(databaseOverPgClient, client)),
    ),
  );

  yield* Effect.logInfo("Partition upkeep", kept);

  const production = yield* waitingOutNeonComputeLimit(
    recordProductionDatabase(process.env, Redacted.value(url)).pipe(Effect.provide(client)),
  );

  if (production !== undefined) yield* Effect.logInfo("Recorded the production database host");

  if (!preview) return;

  const scrubbed = yield* waitingOutNeonComputeLimit(
    scrubForkedPreviewDatabase(process.env, Redacted.value(url)).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo("Preview fork scrub", scrubbed);
});

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  NodeRuntime.runMain(migrateConfiguredDatabase);
}
