import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { FileSystem } from "effect/FileSystem";
import { Path } from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { getTestDB, unmigratedPgliteSqlClient } from "../testing/index.js";
import { DRIZZLE_MIGRATIONS, MIGRATIONS_FOLDER, runWebMigrations } from "./migrator.js";

interface RecordedMigration {
  readonly hash: string;
  readonly created_at: string;
  readonly name: string;
}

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

const folders = Effect.promise(async () =>
  (await readdir(MIGRATIONS_FOLDER)).sort((left, right) => left.localeCompare(right)),
);

function withPlatform<A, E>(
  layer: Layer.Layer<A, E>,
): Layer.Layer<A | NodeServices.NodeServices, E> {
  return Layer.provideMerge(layer, NodeServices.layer);
}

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

const syntheticMigrationsFolder = Effect.gen(function* () {
  const fileSystem = yield* FileSystem;
  const path = yield* Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "migrations-" });

  const write = (name: string, statements = `create table "${name}" (id integer primary key)`) =>
    Effect.gen(function* () {
      yield* fileSystem.makeDirectory(path.join(folder, name));
      yield* fileSystem.writeFileString(path.join(folder, name, "migration.sql"), statements);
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

          yield* write(SECOND);
          assert.deepEqual(yield* runWebMigrations(folder), [SECOND]);
          assert.ok(yield* tableNamed("public", SECOND));
          assert.deepEqual(yield* recordedNames, [FIRST, THIRD, SECOND]);
          assert.deepEqual(yield* runWebMigrations(folder), []);
        }),
      ),
    ),
);

it.effect(
  "a migration that fails commits the ones before it and records neither itself nor any after it",
  () =>
    onFreshDatabase(
      Effect.scoped(
        Effect.gen(function* () {
          const { folder, write } = yield* syntheticMigrationsFolder;
          yield* write(FIRST);
          yield* write(
            SECOND,
            `create table "${SECOND}" (id integer primary key);\n--> statement-breakpoint\nselect 1 / 0`,
          );
          yield* write(THIRD);

          yield* Effect.flip(runWebMigrations(folder));

          expect(yield* recordedNames).toEqual([FIRST]);
          expect(yield* tableNamed("public", FIRST)).toBe(true);
          expect(yield* tableNamed("public", SECOND)).toBe(false);
          expect(yield* tableNamed("public", THIRD)).toBe(false);
        }),
      ),
    ),
);

it.effect("a migration marked no-transaction runs outside one, and again after a failure", () =>
  onFreshDatabase(
    Effect.scoped(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const { folder, write } = yield* syntheticMigrationsFolder;

        const index = sql<{ readonly valid: boolean }>`
          select indisvalid as valid from pg_index where indexrelid = to_regclass('public.label')
        `;

        yield* write(
          FIRST,
          `create table "first" (label text);\n--> statement-breakpoint\ninsert into "first" values ('same'), ('same')`,
        );
        yield* write(
          SECOND,
          `-- no-transaction\ndrop index concurrently if exists "label";\n--> statement-breakpoint\ncreate unique index concurrently "label" on "first" (label)`,
        );
        yield* write(THIRD);

        yield* Effect.flip(runWebMigrations(folder));
        expect(yield* recordedNames).toEqual([FIRST]);
        expect(yield* index).toEqual([{ valid: false }]);

        yield* sql`delete from "first"`;
        expect(yield* runWebMigrations(folder)).toEqual([SECOND, THIRD]);
        expect(yield* index).toEqual([{ valid: true }]);
        expect(yield* recordedNames).toEqual([FIRST, SECOND, THIRD]);
        expect(yield* runWebMigrations(folder)).toEqual([]);
      }),
    ),
  ),
);
