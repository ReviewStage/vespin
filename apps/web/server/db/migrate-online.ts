import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { runWebMigrationOnline } from "@repo/database/core/migrator";
import { waitingOutNeonComputeLimit } from "@repo/database/core/neon-compute-limit";
import { Effect } from "effect";
import { migrationConnectionString } from "./migrate.js";

const migrateOnline = Effect.gen(function* () {
  const folder = process.argv[2] ?? "";
  const url = yield* migrationConnectionString;
  const client = PgClient.layerFrom(PgClient.makeClient({ url }));

  const applied = yield* waitingOutNeonComputeLimit(
    runWebMigrationOnline(folder).pipe(Effect.provide(client)),
  );

  yield* Effect.logInfo(applied ? `Applied ${folder}` : `${folder} was already applied`);
});

NodeRuntime.runMain(migrateOnline);
