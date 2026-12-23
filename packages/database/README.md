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
| `pnpm --filter @repo/web db:migrate:online <folder>` | Apply one online folder a deploy left pending, on `DATABASE_URL_UNPOOLED` |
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
`public.__drizzle_migrations` does not name, in folder-name order, and answers
the names it applied. An ordinary folder runs in a transaction of its own,
under a 5 s `lock_timeout`, that also records its row. A
migration's commit lets go of its locks before the next one starts, and its
`SET LOCAL` settings end with it. A failing migration rolls back alone: the
ones before it stay applied and recorded, and none after it runs. A run holds
a session advisory lock on its one connection, so a second run waits for it, up
to 15 minutes, then reads what it recorded. The history
table sits in `public` rather than Drizzle's default `drizzle` schema, because
`20261013123642_dead_tables_drop` drops that schema and would take the table
with it partway through a fresh database's run.

### Online migrations

`CREATE INDEX CONCURRENTLY` and a backfill that commits per batch cannot run
in a transaction, and `VALIDATE CONSTRAINT` should not hold its lock through
one. A folder whose `migration.sql` opens with this line runs outside any
transaction, one statement at a time (`src/core/online-migration.ts`):

```sql
-- vespin:online <table> [<table>…]
```

It names every table the folder works on. Generate the folder as usual, so its
`snapshot.json` declares the end state, then rewrite its SQL. Its row is
written after its last statement, so a failure leaves it pending and the next
run starts it again from the first statement:

- Every statement must be safe to run again. An index is built with
  `CREATE [UNIQUE] INDEX CONCURRENTLY IF NOT EXISTS`; the runner refuses any
  other `CREATE INDEX`, and drops an invalid index of that name first.
- The runner sets the timeouts before each statement. `lock_timeout` is 2 s,
  and a statement that loses a lock or a deadlock is retried for 2 minutes.
  `statement_timeout` is 30 s, and none for `VALIDATE CONSTRAINT`, `DO`,
  `CALL`, and `CONCURRENTLY`. A `CONCURRENTLY` statement waits 5 minutes
  for a lock, because it waits out every older transaction and blocks no
  write while it does.
- Code may rely on the result (an index for a plan, a validated constraint)
  only from the deploy after the one that applied it.
- A later ordinary migration that needs the index asserts it and never
  repeats the `CREATE INDEX IF NOT EXISTS`, which locks the table before it
  looks at the name:

  ```sql
  DO $$ BEGIN
    IF to_regclass('public.<index>') IS NULL THEN RAISE EXCEPTION '<index> is not built'; END IF;
  END $$;
  ```

A backfill walks the primary key, 500 to 5,000 rows a batch, and commits each:

```sql
DO $$
DECLARE
  last_id uuid := '00000000-0000-0000-0000-000000000000';
  batch uuid[];
BEGIN
  LOOP
    SELECT array_agg(id ORDER BY id) INTO batch FROM (
      SELECT id FROM "<table>" WHERE id > last_id AND "<column>" IS NULL
      ORDER BY id LIMIT 1000 FOR UPDATE
    ) AS picked;
    EXIT WHEN batch IS NULL;
    UPDATE "<table>" SET "<column>" = <value> WHERE id = ANY(batch);
    last_id := batch[cardinality(batch)];
    COMMIT;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;
```

With `FOR UPDATE SKIP LOCKED` the walk passes over rows a live writer holds, so
follow it with a second walk, or a `VALIDATE CONSTRAINT` that fails on any left.

A production deploy does not work on a table over 1 GB
(`pg_total_relation_size`, its indexes and TOAST included). It logs a warning
naming the folder, leaves it pending, applies the folders after it, and
succeeds. Once that deploy is live, run `db:migrate:online <folder>` from `main`
against production. It refuses while an earlier folder is pending, so run
several in order.

A Preview's build has no size limit: it applies every pending folder, in order,
to its own copy of production's data. A folder that cannot finish within
Vercel's 45-minute build limit fails the Preview.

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

### Partitioned tables

`src/models/partitions.ts` lists each table partitioned by time, its period,
and how long its partitions are kept. The maintenance reconcile's `partitions`
step creates partitions 14 days or 2 months ahead, and detaches and drops
those past their retention; a listed table that is not partitioned yet is
passed by. There is no `DEFAULT` partition, so a write with none fails. A
partition is named `<table>_<yyyymmdd>` for the day it starts, and an
unattached table of that name past its retention is dropped as a drop an
earlier run left unfinished.

A `sync_log` partition is emptied before it is detached, in one transaction
with the later rows at or under its highest `txid`, so the log's lowest `txid`
is never below a row a reader can no longer find.

A unique index on a partitioned table holds its partition key, and a migration
runs while the previous deployment serves, so an insert that names a conflict
target loses it one deployment before the table is partitioned.

`write_receipt`'s key spans partitions, which no unique index can hold, so its
`write_receipt_claim` trigger does: an insert locks its user and key, and is
passed over when any partition already holds them.

`db:migrate` runs the same upkeep after its migrations, for a database no
schedule calls.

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
