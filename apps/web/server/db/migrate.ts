import { pathToFileURL } from "node:url";
import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { runWebMigrations } from "@repo/database/core/migrator";
import { waitingOutNeonComputeLimit } from "@repo/database/core/neon-compute-limit";
import {
  confirmDeploymentBranch,
  PREVIEW_FORK_ENVIRONMENT,
  scrubForkedPreviewDatabase,
} from "@repo/database/core/preview-fork-scrub";
import { Config, Effect, type Layer } from "effect";
import type * as SqlClient from "effect/sql/SqlClient";

const migrationConnectionString = Config.Redacted("DATABASE_URL_UNPOOLED");

const PREVIEW_DEPLOYMENT = "preview";

export const migrateDeploymentDatabase = Effect.fn("web/migrateDeploymentDatabase")(function* <
  E extends Error,
>(environment: NodeJS.ProcessEnv, client: Layer.Layer<SqlClient.SqlClient, E>) {
  yield* waitingOutNeonComputeLimit(
    confirmDeploymentBranch(environment).pipe(Effect.provide(client)),
  );

  const applied = yield* waitingOutNeonComputeLimit(
    runWebMigrations().pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo(`Applied ${applied.length} migrations`, applied);

  if (environment[PREVIEW_FORK_ENVIRONMENT.DEPLOYMENT] !== PREVIEW_DEPLOYMENT) return;

  const scrubbed = yield* waitingOutNeonComputeLimit(
    scrubForkedPreviewDatabase(environment).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo("Preview fork scrub", scrubbed);
});

const migrateConfiguredDatabase = Effect.gen(function* () {
  const url = yield* migrationConnectionString;

  yield* migrateDeploymentDatabase(process.env, PgClient.layerFrom(PgClient.makeClient({ url })));
});

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  NodeRuntime.runMain(migrateConfiguredDatabase);
}
