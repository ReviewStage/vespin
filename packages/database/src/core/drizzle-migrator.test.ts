import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { FileSystem } from "effect/FileSystem";
import { Path } from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { getTestDB, unmigratedPgliteSqlClient } from "../testing/index.js";
import {
  DRIZZLE_MIGRATIONS,
  MIGRATIONS_FOLDER,
  ONLINE_MIGRATIONS,
  runWebMigrationOnline,
  runWebMigrations,
} from "./migrator.js";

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
const FIRST_TABLE = "first";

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

const ONLINE_INDEX = `-- vespin:online ${FIRST_TABLE}
create unique index concurrently if not exists "first_label" on "${FIRST_TABLE}" ("label")
--> statement-breakpoint
do $$
begin
  loop
    update "${FIRST_TABLE}" set filled = true
    where id in (select id from "${FIRST_TABLE}" where not filled order by id limit 1);
    exit when not found;
    commit;
  end loop;
end
$$`;

const labelIndexes = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return yield* sql<{ readonly valid: boolean }>`
    select indisvalid as valid from pg_index where indexrelid = to_regclass('public.first_label')
  `;
});

const onlineBetweenOrdinary = Effect.gen(function* () {
  const { folder, write } = yield* syntheticMigrationsFolder;
  yield* write(
    FIRST,
    `create table "${FIRST_TABLE}" (id integer primary key, label text, filled boolean default false)`,
  );
  yield* write(SECOND, ONLINE_INDEX);
  yield* write(
    THIRD,
    `do $$ begin if to_regclass('public.first_label') is null then raise exception 'not built'; end if; end $$`,
  );

  return folder;
});

it.effect("an online migration between ordinary ones is applied in order and recorded once", () =>
  onFreshDatabase(
    Effect.scoped(
      Effect.gen(function* () {
        const folder = yield* onlineBetweenOrdinary;

        expect(yield* runWebMigrations(folder)).toEqual([FIRST, SECOND, THIRD]);
        expect(yield* recordedNames).toEqual([FIRST, SECOND, THIRD]);
        expect(yield* labelIndexes).toEqual([{ valid: true }]);
        expect(yield* runWebMigrations(folder)).toEqual([]);
        expect(yield* runWebMigrationOnline(SECOND, folder)).toBe(false);
      }),
    ),
  ),
);

it.effect(
  "an index a failed online migration left invalid is dropped and built by the next run",
  () =>
    onFreshDatabase(
      Effect.scoped(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const { folder, write } = yield* syntheticMigrationsFolder;
          yield* write(
            FIRST,
            `create table "${FIRST_TABLE}" (id integer primary key, label text, filled boolean default false)`,
          );
          yield* runWebMigrations(folder);
          yield* sql`insert into ${sql(FIRST_TABLE)} (id, label) values (1, 'same'), (2, 'same')`;
          yield* write(SECOND, ONLINE_INDEX);

          yield* Effect.flip(runWebMigrations(folder));
          expect(yield* labelIndexes).toEqual([{ valid: false }]);
          expect(yield* recordedNames).toEqual([FIRST]);

          yield* sql`update ${sql(FIRST_TABLE)} set label = 'other' where id = 2`;
          expect(yield* runWebMigrations(folder)).toEqual([SECOND]);
          expect(yield* labelIndexes).toEqual([{ valid: true }]);
          expect(yield* sql`select id from ${sql(FIRST_TABLE)} where not filled`).toEqual([]);
        }),
      ),
    ),
);

it.effect("an online migration that could not be run again after a failure is refused", () =>
  onFreshDatabase(
    Effect.scoped(
      Effect.gen(function* () {
        const { folder, write } = yield* syntheticMigrationsFolder;
        yield* write(FIRST);
        yield* write(
          SECOND,
          `-- vespin:online first\n/* why */ create index "bare" on "${FIRST}" (id)`,
        );

        const refused = yield* Effect.flip(runWebMigrations(folder));

        expect(refused.message).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS");
        expect(yield* recordedNames).toEqual([FIRST]);
      }),
    ),
  ),
);

it.effect("an online migration that holds only its header is refused rather than recorded", () =>
  onFreshDatabase(
    Effect.scoped(
      Effect.gen(function* () {
        const { folder, write } = yield* syntheticMigrationsFolder;
        yield* write(FIRST, "-- vespin:online first");

        const refused = yield* Effect.flip(runWebMigrations(folder));

        expect(refused.message).toContain("no statement");
        expect(yield* recordedNames).toEqual([]);
      }),
    ),
  ),
);

it.effect(
  "a run that leaves online migrations applies the rest, and each waits for its own run",
  () =>
    onFreshDatabase(
      Effect.scoped(
        Effect.gen(function* () {
          const { folder, write } = yield* syntheticMigrationsFolder;
          yield* write(
            FIRST,
            `create table "${FIRST_TABLE}" (id integer primary key, label text, filled boolean default false)`,
          );
          yield* write(SECOND, ONLINE_INDEX);
          yield* write(THIRD);

          expect(yield* runWebMigrations(folder, ONLINE_MIGRATIONS.LEAVE)).toEqual([FIRST, THIRD]);
          expect(yield* labelIndexes).toEqual([]);

          expect(yield* runWebMigrationOnline(SECOND, folder)).toBe(true);
          expect(yield* labelIndexes).toEqual([{ valid: true }]);
          expect(yield* runWebMigrations(folder)).toEqual([]);
        }),
      ),
    ),
);
