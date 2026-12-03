import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import {
  DRIZZLE_MIGRATIONS,
  MIGRATIONS_FOLDER,
  runWebMigrations,
} from "@repo/database/core/migrator";
import { getTestDB, unmigratedPgliteSqlClient } from "@repo/database/testing";
import { Effect, Layer } from "effect";
import { FileSystem } from "effect/FileSystem";
import { Path } from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Drizzle's migrator applies every folder its history table does not name,
 * so a migration a branch wrote before main's newer ones still applies once
 * the branch lands. A database the old `effect/sql` runner migrated keeps its
 * history under the old file tags, and the runner copies it into Drizzle's
 * table once before the migrator reads it, so such a database re-runs
 * nothing the old runner ran and applies only the migrations written after
 * the move; a tag it cannot place fails the run, naming the tag.
 */

interface RecordedMigration {
  readonly hash: string;
  readonly created_at: string;
  readonly name: string;
}

/** Drizzle's history, in the order it was written. */
const recorded = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<RecordedMigration>`
    select hash, created_at::text as created_at, name
    from ${sql(DRIZZLE_MIGRATIONS.SCHEMA)}.${sql(DRIZZLE_MIGRATIONS.TABLE)} order by id
  `.withoutTransform;

  return rows.map(({ hash, created_at, name }) => ({ hash, created_at, name }));
});

const recordedNames = Effect.map(recorded, (rows) => rows.map((row) => row.name));

const tableNamed = (schema: string, table: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql`
      select 1 from information_schema.tables where table_schema = ${schema} and table_name = ${table}
    `;

    return rows.length > 0;
  });

/** Every folder the generated migrations hold, in name order. */
const folders = Effect.promise(async () =>
  (await readdir(MIGRATIONS_FOLDER)).sort((left, right) => left.localeCompare(right)),
);

function withPlatform<A, E>(
  layer: Layer.Layer<A, E>,
): Layer.Layer<A | NodeServices.NodeServices, E> {
  return Layer.provideMerge(layer, NodeServices.layer);
}

/** A database of its own per test: `it.layer` would share one across the group. */
function onFreshDatabase<A, E, R>(effect: Effect.Effect<A, E, R>) {
  return Effect.provide(effect, withPlatform(unmigratedPgliteSqlClient));
}

it.layer(withPlatform(getTestDB()))(
  "the web migration runner over a database already at the latest migration",
  (it) => {
    it.effect("applies nothing, and has recorded every folder by name", () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* runWebMigrations(), []);
        assert.deepEqual([...(yield* recordedNames)].sort(), yield* folders);
      }),
    );
  },
);

/** A migrations folder of the test's own, one `create table` per migration it is told to write. */
const syntheticMigrationsFolder = Effect.gen(function* () {
  const fileSystem = yield* FileSystem;
  const path = yield* Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "migrations-" });

  const write = (name: string) =>
    Effect.gen(function* () {
      yield* fileSystem.makeDirectory(path.join(folder, name));
      yield* fileSystem.writeFileString(
        path.join(folder, name, "migration.sql"),
        `create table "${name}" (id integer primary key)`,
      );
    });

  return { folder, write };
});

const FIRST = "20260101000000_first";
const SECOND = "20260102000000_second";
const THIRD = "20260103000000_third";

it.effect(
  "a migration named before the latest one applied, landing after it, is applied rather than stepped over",
  () =>
    onFreshDatabase(
      Effect.scoped(
        Effect.gen(function* () {
          const { folder, write } = yield* syntheticMigrationsFolder;
          yield* write(FIRST);
          yield* write(THIRD);
          assert.deepEqual(yield* runWebMigrations(folder), [FIRST, THIRD]);

          // A branch cut before THIRD lands with SECOND after main has applied THIRD.
          yield* write(SECOND);
          assert.deepEqual(yield* runWebMigrations(folder), [SECOND]);
          assert.ok(yield* tableNamed("public", SECOND));
          assert.deepEqual(yield* recordedNames, [FIRST, THIRD, SECOND]);
          assert.deepEqual(yield* runWebMigrations(folder), []);
        }),
      ),
    ),
);
