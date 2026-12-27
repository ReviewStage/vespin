# `@repo/database`

The hosted store's schema, queries, and migrations.

| Command | What it does |
| --- | --- |
| `pnpm db:generate --name=<what_it_does>` | Write the migration that brings the store up to `src/schemas/` |
| `pnpm db:generate --custom --name=<what_it_does>` | Write an empty one for SQL by hand |
| `pnpm --filter @repo/database check:migrations` | Refuse two branches' migrations that do not commute |
| `pnpm --filter @repo/web db:migrate` | Apply what a database has not recorded, on `DATABASE_URL_UNPOOLED` |
| `pnpm --filter @repo/web message-parts:backfill --write` | Copy messages stored before `message_part` into it, then count what still differs; without `--write`, only count |
| `pnpm --filter @repo/database sync:render <migration> <table>…` | Write synced tables' triggers into a migration |

- Commit a generated folder with the code that needs it. Where
  `check:migrations` fails, delete this branch's conflicting folder and every
  later one it added, and generate again.
- A migration that syncs a table, or changes a synced table's columns, needs
  `sync:render`. Never write those triggers by hand.
- Each migration runs in a transaction with a 5 s lock timeout, and the live
  deployment keeps serving meanwhile. Write backfills and online indexes as
  SQL that can run twice.
- Dropping a column takes two deployments
  ([how](../../apps/web/server/README.md#dropping-a-column)).
- Keep the history table in `public`: an old migration drops the `drizzle`
  schema.
