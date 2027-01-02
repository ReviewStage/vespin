import { expect, it } from "@effect/vitest";
import { DRIZZLE_MIGRATIONS } from "@repo/database/core/migrator";
import {
  PREVIEW_FORK_SCRUB_REFUSAL,
  PRODUCTION_NEON_BRANCH,
  PreviewForkScrubRefused,
} from "@repo/database/core/preview-fork-scrub";
import { unmigratedPgliteSqlClient } from "@repo/database/testing";
import { Effect, Layer } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { migrateDeploymentDatabase } from "../server/db/migrate.js";

const PREVIEW = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "fix/flaky-tests" };

it.effect("a Preview build on production's database is refused before any migration runs", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`select set_config('neon.branch_id', ${PRODUCTION_NEON_BRANCH}, false)`;

    const refused = yield* Effect.flip(
      migrateDeploymentDatabase(PREVIEW, Layer.succeed(SqlClient.SqlClient, sql)),
    );

    expect(refused).toBeInstanceOf(PreviewForkScrubRefused);
    expect(refused).toHaveProperty("reason", PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_DATABASE);

    const history = yield* sql`
      select 1 from information_schema.tables
      where table_schema = ${DRIZZLE_MIGRATIONS.SCHEMA} and table_name = ${DRIZZLE_MIGRATIONS.TABLE}
    `;

    expect(history).toEqual([]);
  }).pipe(Effect.provide(unmigratedPgliteSqlClient)),
);
