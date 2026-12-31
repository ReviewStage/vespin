# `@repo/database`

The hosted store's schema, queries, and migrations.

| Command | What it does |
| --- | --- |
| `pnpm db:generate --name=<what_it_does>` | Write the migration that brings the store up to `src/schemas/` |
| `pnpm db:generate --custom --name=<what_it_does>` | Write an empty one for SQL by hand |
| `pnpm --filter @repo/database check:migrations` | Refuse two branches' migrations that do not commute |
| `pnpm --filter @repo/web db:migrate` | Apply what a database has not recorded, on `DATABASE_URL_UNPOOLED` |
| `pnpm --filter @repo/web message-mirror:drift` | Count the source rows `thread` and `message` lack or hold differently, the messages with no source row, and the pins that differ from `manager_chat_pin`; it writes nothing |
| `pnpm --filter @repo/web message-parts:backfill --write` | Copy messages stored before `message_part` into it, then count what still differs; without `--write`, only count |
| `pnpm --filter @repo/database sync:render <migration> <table>…` | Write synced tables' triggers into a migration |

- Commit a generated folder with the code that needs it. Where
  `check:migrations` fails, delete this branch's conflicting folder and every
  later one it added, and generate again.
- A migration that syncs a table, or changes a synced table's columns, needs
  `sync:render`. Never write those triggers by hand.
- Each migration runs in a transaction with a 5 s lock timeout, and the live
  deployment keeps serving meanwhile.
- A migration whose first line is `-- no-transaction` runs outside one, with no
  lock timeout, for `CREATE INDEX CONCURRENTLY`, `VALIDATE CONSTRAINT`, or a
  backfill that commits per batch. A failure leaves it pending, and the next
  deploy runs it again from the top, so write SQL that can run twice: put
  `DROP INDEX CONCURRENTLY IF EXISTS` before the `CREATE`, with a
  `--> statement-breakpoint` between statements. Its `SET` lasts for the rest of
  the run, so `RESET` it.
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
- `thread` and `message` hold a copy of `messages`, `inbox_message`, and
  `description_comment*` under the source row's id, written by the
  `message_mirror_*` triggers. A migration that adds, drops, or renames a column
  of a source updates that source's mirror function and its comparison in
  `src/models/message-mirror.ts`. A message's parts stay in
  `message_part` under the same id. Reads take only a message's pin from them.
- A pin is `message.pinned_at` and who set it. Every write also goes to
  `manager_chat_pin`, for the release before, and a trigger there copies that
  release's writes back. The triggers that notify a changed pin fire on updates
  of `message` alone, since each new message is already notified from its source.
