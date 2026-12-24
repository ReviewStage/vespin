# @repo/database

The hosted store's schema, queries, and migrations. The schema modules under
`src/schemas/` are the source of truth; Drizzle's Effect driver runs every
statement (`src/core/query.ts`'s `Database`). `AGENTS.md`'s Drizzle idioms say
how to write a query and roll out a migration.

## Migrations

| Command | What it does |
| --- | --- |
| `pnpm db:generate --name=<what_it_does>` | Write the folder that brings the newest snapshot up to the schema modules |
| `pnpm db:generate --custom --name=<what_it_does>` | Write a folder for hand-written SQL |
| `pnpm --filter @repo/database check:migrations` | `drizzle-kit check`: refuse two branches' migrations that do not commute (`./scripts/check.sh` runs it) |
| `pnpm --filter @repo/web db:migrate` | Apply what a database has not recorded, on `DATABASE_URL_UNPOOLED` |
| `pnpm --filter @repo/database sync:render <migration> <table>…` | Write synced tables' capture into a migration, around its own statements |

Each migration is a folder, `migrations/<UTC timestamp>_<name>/`, holding
`migration.sql` and the `snapshot.json` the next one is generated from. A
snapshot's `prevIds` names its parent, so the folders form a graph rather than
a journal, and two branches each adding a migration no longer conflict on a
shared file. `drizzle-kit check` reads that graph and fails when two branches
cut from one parent touch the same object; the fix is to delete this branch's
conflicting folder and every later one it added, and regenerate.

`src/core/migrator.ts`'s `runWebMigrations` is the one runner, for
`db:migrate` and for every test database. It applies every folder
`public.__drizzle_migrations` does not name, in folder-name order, each in a
transaction of its own that runs the folder's statements under a 5 s
`lock_timeout` and records its row, and answers the names it applied. A
migration's commit lets go of its locks before the next one starts, and its
`SET LOCAL` settings end with it. A failing migration rolls back alone: the
ones before it stay applied and recorded, and none after it runs. Nothing
serializes two runs: a second process started while the first is under way
reads the history before the first commits, so a database is migrated by
one process at a time, which is the deploy's to keep. The history
table sits in `public` rather than Drizzle's default `drizzle` schema, because
`20261013123642_dead_tables_drop` drops that schema and would take the table
with it partway through a fresh database's run.

### Vespin Sync's capture

A synced table is declared in `src/sync/tables.ts` (`defineSyncTable`): the
topics a write to it notifies on `app_sync`, and the hot columns whose
change notifies nothing. Its trigger function and triggers are rendered from
that declaration (`src/sync/render.ts`) and never written by hand, because
they run inside every write to the table. A migration that syncs a table, or
adds, drops, or renames a column of one, carries its capture: generate the
migration, then `sync:render` it with the table's name, which drops the
table's triggers before the migration's statements and creates them after.
The drift check (`src/sync/__tests__/capture.test.ts`) fails until the
migrated database carries exactly what the declarations render.
