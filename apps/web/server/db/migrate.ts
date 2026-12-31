import { pathToFileURL } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { runWebMigrations } from "@repo/database/core/migrator";
import { waitingOutNeonComputeLimit } from "@repo/database/core/neon-compute-limit";
import {
  confirmProductionBranch,
  PREVIEW_FORK_ENVIRONMENT,
  scrubForkedPreviewDatabase,
} from "@repo/database/core/preview-fork-scrub";
import { Config, Effect } from "effect";

const migrationConnectionString = Config.Redacted("DATABASE_URL_UNPOOLED");

const PREVIEW_DEPLOYMENT = "preview";

const migrateConfiguredDatabase = Effect.gen(function* () {
  const url = yield* migrationConnectionString;
  const client = PgClient.layerFrom(PgClient.makeClient({ url }));

  yield* waitingOutNeonComputeLimit(
    confirmProductionBranch(process.env).pipe(Effect.provide(client)),
  );

  const applied = yield* waitingOutNeonComputeLimit(
    runWebMigrations().pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo(`Applied ${applied.length} migrations`, applied);

  if (process.env[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT] !== PREVIEW_DEPLOYMENT) return;

  const scrubbed = yield* waitingOutNeonComputeLimit(
    scrubForkedPreviewDatabase(process.env).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo("Preview fork scrub", scrubbed);
});

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  NodeRuntime.runMain(migrateConfiguredDatabase);
}
