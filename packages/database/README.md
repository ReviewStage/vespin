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

### The safety check

`tools/migration-safety` reads every folder its `baseline.json` does not name,
in `scripts/repository-checks.sh` and `pnpm lint`. The baseline holds the
folders that stood before the check; add none to it.

An ordinary folder may not, on a table it did not create:

| Rule | Refuses | Write instead |
| --- | --- | --- |
| `index-in-transaction` | `CREATE INDEX`, or a `UNIQUE`, `PRIMARY KEY`, or `EXCLUDE` constraint that builds its index | `CREATE INDEX CONCURRENTLY IF NOT EXISTS` in an online folder, then `USING INDEX` |
| `constraint-without-not-valid` | `FOREIGN KEY` or `CHECK` without `NOT VALID` | `NOT VALID`, then `VALIDATE CONSTRAINT` in an online folder |
| `set-not-null-unproven` | `SET NOT NULL` with no validated `NOT NULL` or `CHECK (col IS NOT NULL)` constraint in an earlier folder | That constraint `NOT VALID`, validated in an online folder first |
| `column-type-rewrite` | A type change, except to `text` or a wider `varchar` from `varchar` | A new column, backfilled online |
| `volatile-default` | `ADD COLUMN` with a serial, identity, stored expression, or a default calling a function not known to be steady | The column alone, `SET DEFAULT`, and an online backfill |
| `online-only-statement` | `VALIDATE CONSTRAINT`, `REINDEX` | An online folder |

An online folder opens with `-- vespin:online`, on its first line and nowhere
else (`online-header-malformed`). It holds only statements that are safe to run again
(`online-not-idempotent`), and no exclusive lock
beside a backfill (`online-lock-with-backfill`). A `DO` block that writes rows
commits inside its loop, and a `CALL` needs a marker, since the check cannot see
its procedure. Schema changes inside a `DO` block follow the ordinary rules
above, and `EXECUTE` counts as a write.

In both, `drop-still-declared` refuses dropping or renaming a table or column
the parent snapshot still declares: remove it from the schema module in one
deploy, and drop it in a later one. The check cannot see deploys, so two folders in one
pull request pass it. It does not read the body of a `DO` block in an ordinary
folder. `CLUSTER` and `VACUUM FULL` are always refused.

The check cannot see whether an online folder has run in production. A `SET NOT
NULL` or `USING INDEX` that depends on one merges after that run.

The naming rules in `docs/STYLE.md` hold in both kinds of folder:

| Rule | Refuses |
| --- | --- |
| `plural-table-name` | A new table, or a table's new name, that is plural |
| `tenant-not-organization-id` | A new `workspace_id` column, or a column renamed to it |
| `created-at-missing` | A new table without `created_at timestamptz NOT NULL DEFAULT now()` |
| `british-stored-value` | A `CHECK` holding a word `scripts/british-spellings.json` lists |

To allow one statement, put the rule and the reason above it:

```sql
-- vespin:migration-safety allow index-in-transaction the table holds one row per workspace
```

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

### The history transfer

Until every database has run it once, the runner first copies the old
`effect/sql` runner's history across. That runner recorded what it applied in
`effect_sql_migrations`, under the file tags of the journal the folders
replaced (`0081_better_auth_1_7`), which Drizzle's migrator never reads. When
`public.__drizzle_migrations` is absent and `effect_sql_migrations` stands, the
runner creates Drizzle's table and writes one row per recorded tag, with the
folder that tag moved to (`src/core/effect-migration-folders.ts`), the
folder's `migration.sql` hash, and the millis its name carries: what Drizzle's
migrator would have written had it applied those folders itself. A recorded
tag with no folder fails the run, naming the tag, and writes nothing.

The folders were made by `drizzle-kit up` from the 0.x journal. 0026 through
0094 were written by hand while drizzle-kit was out of the repository and had
no snapshot, so before `up` each was given the one `generate --custom` writes:
the previous snapshot under a fresh id, its parent the previous id.

The transfer and the map go once production and every preview have migrated,
together with `effect_sql_migrations`.
