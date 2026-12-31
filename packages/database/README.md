# `@repo/database`

The hosted store's schema, queries, and migrations.

| Command | What it does |
| --- | --- |
| `pnpm db:generate --name=<what_it_does>` | Write the migration that brings the store up to `src/schemas/` |
| `pnpm db:generate --custom --name=<what_it_does>` | Write an empty one for SQL by hand |
| `pnpm --filter @repo/database check:migrations` | Refuse two branches' migrations that do not commute |
| `pnpm --filter @repo/web db:migrate` | Apply what a database has not recorded, on `DATABASE_URL_UNPOOLED` |
| `pnpm --filter @repo/web db:migrate:online <folder>` | Apply one online migration a production deploy left pending, on `DATABASE_URL_UNPOOLED` |
| `pnpm --filter @repo/web message-parts:backfill --write` | Copy messages stored before `message_part` into it, then count what still differs; without `--write`, only count |
| `pnpm --filter @repo/database sync:render <migration> <table>…` | Write synced tables' triggers into a migration |

- Commit a generated folder with the code that needs it. Where
  `check:migrations` fails, delete this branch's conflicting folder and every
  later one it added, and generate again.
- A migration that syncs a table, or changes a synced table's columns, needs
  `sync:render`. Never write those triggers by hand.
- Each migration runs in a transaction with a 5 s lock timeout, and the live
  deployment keeps serving meanwhile. Build an index on a table in use,
  validate a constraint, or backfill in an [online migration](#online-migrations).
- A run holds an advisory lock. A second run waits for it up to 15 minutes.
- Dropping a column takes two deployments
  ([how](../../apps/web/server/README.md#dropping-a-column)).
- Every foreign key names its `ON DELETE`. A column naming who did something on
  a row the workspace keeps is `SET NULL`; a row that is one member's own is
  `CASCADE`, as are the Slack mappings, which mean nothing once Slack is
  disconnected. `memory.manager_id` is `CASCADE` because a memory without one is
  read by the whole workspace.
- `user_id` on `agent`, `conversations`, `messages`, `turns`, `automation`, and
  `automation_run` is null once its account is deleted. An agent with no owner is
  read-only: finders that lead to a write skip it. Account deletion deletes what
  was the member's alone (`deletePersonalAgents`), which no key does.
- Keep the history table in `public`: an old migration drops the `drizzle`
  schema.

## Online migrations

A migration whose `migration.sql` opens with `-- vespin:online` runs outside a
transaction, one statement at a time. Generate it as usual, so its snapshot
declares the end state, then rewrite its SQL.

- A failure leaves it pending, and the next run starts again from its first
  statement, so every statement must be safe to run twice.
- Build an index with `CREATE [UNIQUE] INDEX CONCURRENTLY IF NOT EXISTS`. The
  runner refuses any other `CREATE INDEX`, and first drops an invalid index a
  failed build left under that name.
- Add a foreign key or check `NOT VALID` in an ordinary migration, and run
  `VALIDATE CONSTRAINT` in an online one after it.
- A statement waits 2 s for a lock, and is retried for 2 minutes when it loses
  one. It may run for 30 s, or without limit where it is `VALIDATE CONSTRAINT`,
  `DO`, `CALL`, or `CONCURRENTLY`. `CONCURRENTLY` waits 5 minutes for a lock: it
  waits out older transactions, and blocks no write meanwhile.
- A production deploy leaves it pending and logs a warning. Once that deploy is
  live, run `db:migrate:online <folder>` from `main` against production, in
  folder order. A deploy that starts meanwhile waits, and fails after 15
  minutes. Every other run, a Preview's build included, applies it in order
  with the rest.
- Merge code or a migration that needs its result only after that production
  run. Such a migration asserts the index, since `CREATE INDEX IF NOT EXISTS`
  locks the table before it looks at the name:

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

`FOR UPDATE SKIP LOCKED` passes over rows a live writer holds, so follow it with
a second walk, or a `VALIDATE CONSTRAINT` that fails on any left.
