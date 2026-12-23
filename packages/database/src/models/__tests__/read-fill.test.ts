import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "../../testing/index.js";

const MIGRATION = "20261223165919_read_fill";

const EARLIER = "2026-12-20T12:00:00.000Z";
const LATER = "2026-12-21T12:00:00.000Z";

const statementsWriting = (table: string) =>
  Effect.map(migrationStatements(MIGRATION), (statements) =>
    statements.filter((statement) => statement.startsWith(`INSERT INTO "${table}"`)),
  );

const marksOf = (userId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql<{
      readonly subject: string;
      readonly through: string | null;
      readonly unread: boolean;
      readonly done: string | null;
    }>`
      select coalesce(thread_root_message_id, agent_id, task_id, inbox_item_id, comment_thread_id)::text as subject,
        to_char(read_through at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as through,
        marked_unread as unread,
        to_char(done_through at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as done
      from read where user_id = ${userId}
    `;

    return new Map(rows.map((row) => [row.subject, [row.through, row.unread, row.done]]));
  });

const openSubjects = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const reader = yield* openAccount;
  const workspaceId = yield* openWorkspace(reader);
  const { id: agentId } = yield* openManagerAgent(reader, workspaceId);
  const { id: taskId } = yield* startTask(reader, { name: "Payroll" });
  const itemId = yield* openInboxItem(reader, workspaceId, null, agentId, true);
  const rootId = randomUUID();
  const commentThreadId = randomUUID();

  yield* sql`
    insert into inbox_message (id, author, text, agent_id, chat_id, author_name, client_key, created_at)
    values (${rootId}, 'agent', 'Cutting', ${agentId}, 'r1', 'Release manager', ${randomUUID()}, now())
  `;
  yield* sql`
    insert into description_comment_thread (id, workspace_id, task_id, scope, quote, section, status, revision, created_at, updated_at)
    values (${commentThreadId}, ${workspaceId}, ${taskId}, 'text', 'Payroll', '', 'open', 1, now(), now())
  `;

  yield* sql`insert into agent_read (user_id, agent_id, read_through) values (${reader}, ${agentId}, ${EARLIER})`;
  yield* sql`insert into task_read (user_id, task_id, marked_unread) values (${reader}, ${taskId}, true)`;
  yield* sql`insert into inbox_item_read (user_id, item_id, read_through) values (${reader}, ${itemId}, ${EARLIER})`;
  yield* sql`insert into comment_thread_read (user_id, thread_id, read_through) values (${reader}, ${commentThreadId}, ${EARLIER})`;
  yield* sql`
    insert into thread_read (user_id, agent_id, thread_kind, thread_id, read_through, done_through)
    values (${reader}, ${agentId}, 'manager_chat', 'r1', ${EARLIER}, ${EARLIER}),
      (${reader}, ${agentId}, 'manager_chat', 'gone', ${EARLIER}, null)
  `;

  return { reader, agentId, taskId, itemId, rootId, commentThreadId };
});

it.layer(getTestDB())("the five read tables' marks", (it) => {
  it.effect("are filled into read, a thread's on its root message and one on no message left", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { reader, agentId, taskId, itemId, rootId, commentThreadId } = yield* openSubjects;
      yield* sql`delete from read where user_id = ${reader}`;

      const fills = yield* statementsWriting("read");
      yield* Effect.forEach([...fills, ...fills], (statement) => sql.unsafe(statement));

      expect(yield* marksOf(reader)).toEqual(
        new Map([
          [agentId, [EARLIER, false, null]],
          [taskId, [null, true, null]],
          [itemId, [EARLIER, false, null]],
          [commentThreadId, [EARLIER, false, null]],
          [rootId, [EARLIER, false, EARLIER]],
        ]),
      );
    }),
  );

  it.effect("follow a write the release before makes", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { reader, agentId, taskId, itemId, rootId, commentThreadId } = yield* openSubjects;

      yield* sql`update agent_read set read_through = ${LATER} where user_id = ${reader}`;
      yield* sql`update task_read set read_through = ${LATER}, marked_unread = false where user_id = ${reader}`;
      yield* sql`update inbox_item_read set marked_unread = true where user_id = ${reader}`;
      yield* sql`update comment_thread_read set read_through = ${LATER} where user_id = ${reader}`;
      yield* sql`update thread_read set done_through = null, marked_unread = true where user_id = ${reader}`;

      expect(yield* marksOf(reader)).toEqual(
        new Map([
          [agentId, [LATER, false, null]],
          [taskId, [LATER, false, null]],
          [itemId, [EARLIER, true, null]],
          [commentThreadId, [LATER, false, null]],
          [rootId, [EARLIER, true, null]],
        ]),
      );
    }),
  );

  it.effect("keep what the new release wrote where an old write left it unchanged", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { reader, agentId, taskId, itemId, rootId, commentThreadId } = yield* openSubjects;

      yield* sql`update read set read_through = ${LATER} where user_id = ${reader} and task_id is null`;
      yield* sql`update read set marked_unread = false where user_id = ${reader} and task_id = ${taskId}`;

      yield* sql`update agent_read set marked_unread = true where user_id = ${reader}`;
      yield* sql`update task_read set read_through = ${LATER} where user_id = ${reader}`;
      yield* sql`update inbox_item_read set marked_unread = true where user_id = ${reader}`;
      yield* sql`update comment_thread_read set marked_unread = true where user_id = ${reader}`;
      yield* sql`update thread_read set done_through = null where user_id = ${reader}`;

      expect(yield* marksOf(reader)).toEqual(
        new Map([
          [agentId, [LATER, true, null]],
          [taskId, [LATER, false, null]],
          [itemId, [LATER, true, null]],
          [commentThreadId, [LATER, true, null]],
          [rootId, [LATER, false, null]],
        ]),
      );
    }),
  );

  it.effect("log to a device's old cursor under the names read's own writes log", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { reader } = yield* openSubjects;

      const logged = sql<{ readonly entry: string }>`
        select distinct table_name || ' ' || (
          select string_agg(each.key || '=' || each.value, ',') from jsonb_array_elements(key) as named,
            jsonb_each_text(named) as each where each.value is not null
              and (each.key = split_part(table_name, '.', 2))
        ) as entry
        from sync_log where table_name like 'read.%' and topics @> ${JSON.stringify([["account", reader]])}::jsonb
      `.pipe(Effect.map((rows) => rows.map((row) => row.entry).toSorted()));

      const captured = yield* logged;
      yield* sql`delete from sync_log where table_name like 'read.%'`;
      const carried = yield* statementsWriting("sync_log");
      yield* Effect.forEach(carried, (statement) => sql.unsafe(statement));

      expect(captured).toHaveLength(5);
      expect(yield* logged).toEqual(captured);
    }),
  );
});
