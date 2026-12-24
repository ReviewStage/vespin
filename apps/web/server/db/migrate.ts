import { pathToFileURL } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import {
  MIGRATIONS_FOLDER,
  ONLINE_MIGRATIONS,
  runWebMigrations,
} from "@repo/database/core/migrator";
import { waitingOutNeonComputeLimit } from "@repo/database/core/neon-compute-limit";
import {
  PREVIEW_FORK_ENVIRONMENT,
  recordProductionDatabase,
  scrubForkedPreviewDatabase,
} from "@repo/database/core/preview-fork-scrub";
import { Config, Effect, Redacted } from "effect";

export const migrationConnectionString = Config.Redacted("DATABASE_URL_UNPOOLED");

const DEPLOYMENT = { PREVIEW: "preview", PRODUCTION: "production" } as const;

const migrateConfiguredDatabase = Effect.gen(function* () {
  const deployment = process.env[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT];
  const url = yield* migrationConnectionString;
  const client = PgClient.layerFrom(PgClient.makeClient({ url }));

  const applied = yield* waitingOutNeonComputeLimit(
    runWebMigrations(
      MIGRATIONS_FOLDER,
      deployment === DEPLOYMENT.PRODUCTION ? ONLINE_MIGRATIONS.LEAVE : ONLINE_MIGRATIONS.RUN,
    ).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo(`Applied ${applied.length} migrations`, applied);

  const production = yield* waitingOutNeonComputeLimit(
    recordProductionDatabase(process.env, Redacted.value(url)).pipe(Effect.provide(client)),
  );

  if (production !== undefined) yield* Effect.logInfo("Recorded the production database host");

  if (deployment !== DEPLOYMENT.PREVIEW) return;

  const scrubbed = yield* waitingOutNeonComputeLimit(
    scrubForkedPreviewDatabase(process.env, Redacted.value(url)).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo("Preview fork scrub", scrubbed);
});

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  NodeRuntime.runMain(migrateConfiguredDatabase);
}
