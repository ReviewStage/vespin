import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { pgTable, text, uuid } from "drizzle-orm/pg-core";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import {
  deleteReadStateForTargets,
  markTargetRead,
  markTargetUnread,
} from "../../models/read-state.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { timestamptz } from "../../schemas/_helpers.js";
import {
  expectTopicsFire,
  getTestDB,
  installSyncTables,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  startTask,
  syncDrift,
} from "../../testing/index.js";
import { TOPIC } from "../notification.js";
import { defineSyncTable, TOPIC_ON } from "../sync-table.js";
import { SYNC_TABLES } from "../tables.js";

const PROBE_PARENT = pgTable("sync_probe_parent", {
  id: uuid("id").primaryKey(),
  groupId: uuid("group_id").notNull(),
  agentId: text("agent_id"),
});

const probeColumns = {
  id: uuid("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  taskId: text("task_id"),
  groupId: uuid("group_id"),
  title: text("title").notNull(),
  touchedAt: timestamptz("touched_at"),
};

const PROBE = pgTable("sync_probe", probeColumns);

const PROBE_WITH_NOTE = pgTable("sync_probe", { ...probeColumns, note: text("note") });

const PROBE_SQL = [
  "create table sync_probe_parent (id uuid primary key, group_id uuid not null, agent_id text)",
  "create table sync_probe (id uuid primary key, workspace_id text not null, task_id text, group_id uuid, title text not null, touched_at timestamptz)",
];

const probeSync = defineSyncTable(PROBE, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: PROBE.workspaceId },
    { kind: TOPIC.TASK, column: PROBE.taskId },
    {
      through: PROBE_PARENT,
      key: PROBE_PARENT.groupId,
      by: PROBE.groupId,
      topics: [{ kind: TOPIC.AGENT, column: PROBE_PARENT.agentId }],
    },
  ],
  ignore: [PROBE.touchedAt],
});

const probeWithNoteSync = defineSyncTable(PROBE_WITH_NOTE, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: PROBE_WITH_NOTE.workspaceId },
    { kind: TOPIC.TASK, column: PROBE_WITH_NOTE.taskId },
    {
      through: PROBE_PARENT,
      key: PROBE_PARENT.groupId,
      by: PROBE_WITH_NOTE.groupId,
      topics: [{ kind: TOPIC.AGENT, column: PROBE_PARENT.agentId }],
    },
  ],
  ignore: [PROBE_WITH_NOTE.touchedAt],
});

const probeDB = Layer.provideMerge(
  Layer.effectDiscard(
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;

      for (const statement of PROBE_SQL) yield* client.unsafe(statement);
      yield* installSyncTables([probeSync]);
    }),
  ),
  getTestDB(),
);

it.layer(probeDB)("the drift check on a synced table", (it) => {
  it.effect("a column added fails it until the table's triggers are regenerated", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      yield* client.unsafe("alter table sync_probe add column note text");

      const before = yield* syncDrift([...SYNC_TABLES, probeWithNoteSync]);
      yield* installSyncTables([probeWithNoteSync]);
      const after = yield* syncDrift([...SYNC_TABLES, probeWithNoteSync]);

      assert.deepEqual(
        before.map((object) => object.object),
        ["app_sync_update"],
      );
      assert.deepEqual(after, []);
    }),
  );

  it.effect("a sync trigger no declaration renders fails it", () =>
    Effect.gen(function* () {
      const drift = yield* syncDrift(SYNC_TABLES);

      assert.deepEqual(
        drift.map((object) => [object.table, object.object, object.rendered]).sort(),
        [
          ["sync_probe", "app_sync_update", undefined],
          ["sync_probe", "app_sync_write", undefined],
        ],
      );
    }),
  );
});

it.layer(getTestDB())("the drift check on the migrated database", (it) => {
  it.effect("passes: it carries exactly the capture the declarations render", () =>
    Effect.gen(function* () {
      assert.deepEqual(
        yield* syncDrift(SYNC_TABLES),
        [],
        "regenerate the drifted tables' capture: pnpm --filter @repo/database sync:render <migration> <table>…",
      );
    }),
  );
});

const CHANGE_PROBE = pgTable("sync_change_probe", {
  id: uuid("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
});

const changeProbeDB = Layer.provideMerge(
  Layer.effectDiscard(
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;

      yield* client.unsafe(
        "create table sync_change_probe (id uuid primary key, workspace_id text not null, title text not null, body text not null)",
      );

      yield* installSyncTables([
        defineSyncTable(CHANGE_PROBE, {
          topics: [
            {
              kind: TOPIC.WORKSPACE,
              column: CHANGE_PROBE.workspaceId,
              on: TOPIC_ON.CHANGE,
              changes: [CHANGE_PROBE.title],
            },
          ],
        }),
      ]);
    }),
  ),
  getTestDB(),
);

it.layer(changeProbeDB)("a topic that fires on a change", (it) => {
  it.effect("fires on an insert, a listed column's update, a move, and a delete", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const id = randomUUID();

      yield* expectTopicsFire(
        sql`insert into sync_change_probe values (${id}, 'workspace-a', 'Draft', '')`,
        [[TOPIC.WORKSPACE, "workspace-a"]],
      );

      yield* expectTopicsFire(sql`update sync_change_probe set title = 'Plan' where id = ${id}`, [
        [TOPIC.WORKSPACE, "workspace-a"],
      ]);

      yield* expectTopicsFire(
        sql`update sync_change_probe set workspace_id = 'workspace-b' where id = ${id}`,
        [
          [TOPIC.WORKSPACE, "workspace-a"],
          [TOPIC.WORKSPACE, "workspace-b"],
        ],
      );

      yield* expectTopicsFire(sql`delete from sync_change_probe where id = ${id}`, [
        [TOPIC.WORKSPACE, "workspace-b"],
      ]);
    }),
  );

  it.effect("stays silent on an update to an unlisted column", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const id = randomUUID();
      yield* sql`insert into sync_change_probe values (${id}, 'workspace-a', 'Draft', '')`;

      yield* expectTopicsFire(
        sql`update sync_change_probe set body = 'streamed text' where id = ${id}`,
        [],
      );
    }),
  );
});

const loggedRows = (table: string, txids: readonly string[]) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) =>
      sql<{
        key: unknown;
      }>`select key from sync_log where table_name = ${table} and txid::text in ${sql.in(txids)}`,
  );

it.layer(getTestDB())("a Manager chat's capture", (it) => {
  it.effect(
    "wakes the workspace's Manager chats on a message, its settle, a reaction, a pin, and a root's summary, logs each reaction, pin, and summary, and stays silent on a voice line's growth",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const { id: agentId } = yield* openManagerAgent(owner, workspaceId);
        const agent = [TOPIC.AGENT, agentId] as const;
        const chats = [TOPIC.WORKSPACE_MANAGER_CHATS, workspaceId] as const;
        const messageKey = { agent_id: agentId, message_id: "a1a1a1a1", inbox_message_id: null };

        yield* expectTopicsFire(
          sql`insert into inbox_message (author, text, agent_id, chat_id, author_name, client_key, created_at, growing) values ('agent', 'Cutting', ${agentId}, 'a1a1a1a1', 'Release manager', ${randomUUID()}, now(), true)`,
          [agent, chats],
        );

        yield* expectTopicsFire(
          sql`update inbox_message set line_id = gen_random_uuid() where agent_id = ${agentId} and chat_id = 'a1a1a1a1'`,
          [agent],
        );

        yield* expectTopicsFire(
          sql`update inbox_message set text = 'Cutting the release' where agent_id = ${agentId} and chat_id = 'a1a1a1a1'`,
          [agent],
        );

        yield* expectTopicsFire(
          sql`update inbox_message set growing = false where agent_id = ${agentId} and chat_id = 'a1a1a1a1'`,
          [agent, chats],
        );

        const reacted = yield* expectTopicsFire(
          sql`insert into manager_chat_reaction (agent_id, message_id, reactor_kind, kind, emoji, created_at) values (${agentId}, 'a1a1a1a1', ${MANAGER_CHAT_AUTHOR.AGENT}, 'eyes', '👀', now())`,
          [agent, chats],
        );

        const unreacted = yield* expectTopicsFire(
          sql`delete from manager_chat_reaction where agent_id = ${agentId}`,
          [agent, chats],
        );

        const pinned = yield* expectTopicsFire(
          sql`insert into manager_chat_pin (agent_id, message_id, pinned_by_kind, pinned_at) values (${agentId}, 'a1a1a1a1', ${MANAGER_CHAT_AUTHOR.AGENT}, now())`,
          [agent, chats],
        );

        const unpinned = yield* expectTopicsFire(
          sql`delete from manager_chat_pin where agent_id = ${agentId}`,
          [agent, chats],
        );

        const [root] = yield* sql<{
          id: string;
        }>`select id from inbox_message where agent_id = ${agentId} and chat_id = 'a1a1a1a1'`;

        const replied = yield* expectTopicsFire(
          sql`insert into inbox_message (author, text, agent_id, chat_id, thread_root, author_name, client_key, created_at) values ('agent', 'Cut', ${agentId}, 'b1b1b1b1', 'a1a1a1a1', 'Release manager', ${randomUUID()}, now())`,
          [agent, chats],
        );

        assert.ok(
          (yield* loggedRows("inbox_message", replied.txids)).some(
            (row) =>
              JSON.stringify(row.key) ===
              JSON.stringify([{ id: root?.id, chat_id: "a1a1a1a1", thread_root: null }]),
          ),
          "a reply logs its root's summary, in the reply's own transaction",
        );

        for (const [table, write] of [
          ["manager_chat_reaction", reacted],
          ["manager_chat_reaction", unreacted],
          ["manager_chat_pin", pinned],
          ["manager_chat_pin", unpinned],
        ] as const) {
          assert.deepEqual(yield* loggedRows(table, write.txids), [{ key: [messageKey] }]);
        }
      }),
  );
});

it.layer(getTestDB())("a follower's capture", (it) => {
  it.effect(
    "wakes a task and its workspace, or an agent alone, on a follow, a switch, and an unfollow",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const { id: taskId, workspaceId } = yield* startTask(owner, { name: "Payroll" });
        const { id: agentId } = yield* openManagerAgent(owner, workspaceId);

        for (const [kind, id, workspace] of [
          ["task", taskId, [[TOPIC.WORKSPACE, workspaceId]]],
          ["agent", agentId, []],
        ] as const) {
          const topics = [[TOPIC.AGENT, id], [TOPIC.TASK, id], ...workspace] as const;

          yield* expectTopicsFire(
            sql`insert into follower (target_kind, target_id, user_id) values (${kind}, ${id}, ${teammate})`,
            topics,
          );
          yield* expectTopicsFire(
            sql`update follower set machines = true where target_id = ${id} and user_id = ${teammate}`,
            topics,
          );
          yield* expectTopicsFire(
            sql`delete from follower where target_id = ${id} and user_id = ${teammate}`,
            topics,
          );
        }
      }),
  );
});

it.layer(getTestDB())("a task's reach", (it) => {
  it.effect(
    "logs the task's reach when its GitHub access changes, without notifying it to a listener",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const owner = yield* openAccount;
        const { id, workspaceId } = yield* startTask(owner, { name: "Payroll" });

        const { txids } = yield* expectTopicsFire(
          sql`update task set github_access = 'token' where id = ${id}`,
          [
            [TOPIC.TASK, id],
            [TOPIC.WORKSPACE, workspaceId],
          ],
        );

        const logged = yield* sql<{
          readonly topics: readonly (readonly [string, string])[];
        }>`select topics from sync_log where table_name = 'task' and txid::text in ${sql.in(txids)}`;

        assert.deepEqual(
          logged.flatMap((row) => row.topics.filter(([kind]) => kind === TOPIC.REACH)),
          [[TOPIC.REACH, id]],
        );
      }),
  );
});

it.layer(getTestDB())("a Manager's Everyone entry", (it) => {
  it.effect("wakes its workspace, its own readers and its tasks' readers as it goes", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id, workspaceId } = yield* startTask(owner, { name: "Payroll" });
      const manager = yield* openManagerAgent(owner, workspaceId);
      yield* sql`update task set manager_agent_id = ${manager.id} where id = ${id}`;

      yield* expectTopicsFire(sql`delete from manager_everyone where agent_id = ${manager.id}`, [
        [TOPIC.AGENT, manager.id],
        [TOPIC.WORKSPACE, workspaceId],
        [TOPIC.WORKSPACE_AUTOMATIONS, workspaceId],
        [TOPIC.TASK, id],
      ]);
    }),
  );
});

it.layer(getTestDB())("a task's description save", (it) => {
  it.effect("wakes the task's own readers and never its workspace's", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id } = yield* startTask(owner, { name: "Payroll" });

      yield* expectTopicsFire(
        sql`update task set description = 'Pay on the first', updated_at = now() where id = ${id}`,
        [[TOPIC.TASK, id]],
      );
    }),
  );
});

it.layer(getTestDB())("a task's stall", (it) => {
  it.effect("wakes no reader when a quiet task is nudged", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id } = yield* startTask(owner, { name: "Payroll" });

      yield* expectTopicsFire(
        sql`update task set stall_state = '{"nudges":1}'::jsonb where id = ${id}`,
        [],
      );
    }),
  );
});

it.layer(getTestDB())("an agent's wakeup", (it) => {
  it.effect("wakes no reader when it is booked", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id } = yield* openManagerAgent(owner);

      yield* expectTopicsFire(
        sql`update agent set wakeup_due_at = now(), wakeup_state = '{"id":"booked"}'::jsonb where id = ${id}`,
        [],
      );
    }),
  );
});

it.layer(getTestDB())("an agent's boot", (it) => {
  it.effect("wakes its agent's, its task's, and its workspace's readers", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id: taskId, workspaceId } = yield* startTask(owner, { name: "Payroll" });
      const agentId = yield* openTaskAgent(owner, workspaceId, taskId);

      yield* expectTopicsFire(
        sql`update agent set boot_state = '{"phase":"starting"}'::jsonb where id = ${agentId}`,
        [
          [TOPIC.AGENT, agentId],
          [TOPIC.TASK, taskId],
          [TOPIC.WORKSPACE, workspaceId],
        ],
      );
    }),
  );
});

it.layer(getTestDB())("a browser tab's capture", (it) => {
  it.effect("wakes and logs a cursor move under its agent's topic as well as its task's", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const conversationId = yield* openAgentConversation(owner, workspaceId);

      const [agent] = yield* sql<{
        agentId: string;
        taskId: string;
      }>`select id as "agentId", task_id as "taskId" from agent where conversation_id = ${conversationId}`;

      const { agentId, taskId } = agent ?? assert.fail("no agent");
      const tabId = randomUUID();

      yield* sql`insert into agent_browser_tab (id, conversation_id, task_id, target_id, address, opened_by, created_at) values (${tabId}, ${conversationId}, ${taskId}, 'target-1', 'http://localhost:3000/', 'agent', now())`;

      const pointed = yield* expectTopicsFire(
        sql`update agent_browser_tab set cursor_x = 12, cursor_y = 34, cursor_at = now() where id = ${tabId}`,
        [
          [TOPIC.TASK, taskId],
          [TOPIC.AGENT, agentId],
        ],
      );

      const [logged] = yield* sql<{
        topics: unknown;
      }>`select topics from sync_log where table_name = 'agent_browser_tab' and txid::text in ${sql.in(pointed.txids)}`;

      assert.deepEqual(logged?.topics, [
        [TOPIC.AGENT, agentId],
        [TOPIC.TASK, taskId],
      ]);
    }),
  );
});

it.layer(getTestDB())("a read mark's capture", (it) => {
  it.effect("wakes its reader, and an Inbox item's task and agent too", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const task = yield* startTask(owner, { name: "Billing" });
      const manager = yield* openManagerAgent(owner, workspaceId);
      const itemId = yield* openInboxItem(owner, workspaceId, task.id, manager.id, false);

      const reader = yield* memberDb(owner);

      yield* expectTopicsFire(
        markTargetRead(reader, { kind: READ_STATE_TARGET.TASK, id: task.id }, new Date()),
        [[TOPIC.ACCOUNT_TASK_READ, owner]],
      );

      const item = { kind: READ_STATE_TARGET.INBOX_ITEM, id: itemId } as const;

      const ofItem = [
        [TOPIC.ACCOUNT_INBOX, owner],
        [TOPIC.TASK, task.id],
        [TOPIC.AGENT, manager.id],
      ] as const;

      yield* expectTopicsFire(markTargetUnread(reader, item), ofItem);
      yield* expectTopicsFire(markTargetUnread(reader, item), []);

      const deleted = yield* expectTopicsFire(
        deleteReadStateForTargets(item.kind, [itemId]),
        ofItem,
      );

      const [logged] = yield* sql<{
        key: unknown;
      }>`select key from sync_log where table_name = 'read_state' and txid::text in ${sql.in(deleted.txids)}`;

      assert.deepEqual(logged?.key, [
        { user_id: owner, target_kind: item.kind, target_id: itemId, scope_id: "" },
      ]);
    }),
  );

  it.effect("names its kind's topic alone, and looks up no id that need not be a uuid", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;

      const topicOf = {
        [READ_STATE_TARGET.TASK]: TOPIC.ACCOUNT_TASK_READ,
        [READ_STATE_TARGET.AGENT]: TOPIC.ACCOUNT_TASK_READ,
        [READ_STATE_TARGET.MANAGER_CHAT_THREAD]: TOPIC.ACCOUNT_THREAD_READ,
        [READ_STATE_TARGET.COMMENT_THREAD]: TOPIC.ACCOUNT_COMMENT_READ,
      };

      for (const [kind, topic] of Object.entries(topicOf)) {
        const ofReader = [[topic, owner]] as const;
        const mark = sql`user_id = ${owner} and target_kind = ${kind} and target_id = 'not-a-uuid'`;

        yield* expectTopicsFire(
          sql`insert into read_state (user_id, target_kind, target_id) values (${owner}, ${kind}, 'not-a-uuid')`,
          ofReader,
        );

        yield* expectTopicsFire(
          sql`update read_state set marked_unread = true where ${mark}`,
          ofReader,
        );

        yield* expectTopicsFire(sql`delete from read_state where ${mark}`, ofReader);
      }
    }),
  );
});

const openChildConversation = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const owner = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const parent = yield* openAgentConversation(owner, workspaceId);
  const child = yield* openAgentConversation(owner, workspaceId);

  yield* sql`update conversations set parent_conversation_id = ${parent} where id = ${child}`;
  yield* sql`insert into messages (user_id, conversation_id, seq, client_id, role, parts, placed_at) values (${owner}, ${child}, 0, 'streamed', 'assistant', '[]'::jsonb, now())`;

  return { sql, parent, child };
});

it.layer(getTestDB())("a child conversation's journal", (it) => {
  it.effect("wakes its own transcript on a streamed part and never its parent's", () =>
    Effect.gen(function* () {
      const { sql, child } = yield* openChildConversation;

      yield* expectTopicsFire(
        sql`with bumped as (update conversations set journal_revision = journal_revision + 1 where id = ${child} returning id) update messages set parts = '[{"type":"text","text":"Hello"}]'::jsonb where conversation_id in (select id from bumped)`,
        [[TOPIC.CONVERSATION, child]],
      );
    }),
  );

  it.effect("wakes its parent when a line is withdrawn", () =>
    Effect.gen(function* () {
      const { sql, parent, child } = yield* openChildConversation;

      yield* expectTopicsFire(
        sql`update conversations set journal_revision = journal_revision + 1, rewound_revision = journal_revision + 1 where id = ${child}`,
        [
          [TOPIC.CONVERSATION, child],
          [TOPIC.CONVERSATION, parent],
        ],
      );
    }),
  );
});

it.layer(getTestDB())("a kept message copy's capture", (it) => {
  it.effect("wakes the agent whose message holds the copy, not the agent it was copied from", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const { id: holderId } = yield* openManagerAgent(owner, yield* openWorkspace(owner));

      const key = {
        holder_agent_id: holderId,
        holder_message_id: "a1a1a1a1",
        agent_id: randomUUID(),
        message_id: "b2b2b2b2",
      };

      const kept = yield* expectTopicsFire(
        sql`insert into message_quote ${sql.insert({ ...key, preview: "{}", created_at: new Date(0) })}`,
        [[TOPIC.AGENT, holderId]],
      );

      assert.deepEqual(yield* loggedRows("message_quote", kept.txids), [{ key: [key] }]);

      yield* expectTopicsFire(sql`delete from message_quote where holder_agent_id = ${holderId}`, [
        [TOPIC.AGENT, holderId],
      ]);
    }),
  );
});

it.layer(getTestDB())("an agent's queue's capture", (it) => {
  it.effect("wakes the agent alone, never the task or workspace its other columns wake", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

      const [row] = yield* sql<{
        id: string;
      }>`select task_id as id from agent where id = ${agentId}`;

      assert.ok(row !== undefined);

      yield* expectTopicsFire(
        sql`update agent set queue_revision = queue_revision + 1 where id = ${agentId}`,
        [[TOPIC.AGENT, agentId]],
      );

      yield* expectTopicsFire(
        sql`update agent set queue_paused_because = 'stopped' where id = ${agentId}`,
        [[TOPIC.AGENT, agentId]],
      );

      yield* expectTopicsFire(sql`update agent set archived_at = now() where id = ${agentId}`, [
        [TOPIC.AGENT, agentId],
        [TOPIC.TASK, row.id],
        [TOPIC.WORKSPACE, workspaceId],
      ]);
    }),
  );
});

it.layer(getTestDB())("an account's access topic", (it) => {
  it.effect("is named by each write that moves what the account reaches, and by no other", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const reader = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const { id: taskId } = yield* startTask(reader, { name: "Payroll" });

      const ofReader = sql`user_id = ${reader}`;
      const account = [TOPIC.ACCOUNT, reader] as const;
      const access = [TOPIC.ACCOUNT_ACCESS, reader] as const;
      const inbox = [TOPIC.ACCOUNT_INBOX, reader] as const;
      const moved = [account, access, inbox];

      const membership = [
        ...moved,
        [TOPIC.WORKSPACE, workspaceId],
        [TOPIC.WORKSPACE_PEOPLE, workspaceId],
        [TOPIC.WORKSPACE_AUTOMATIONS, workspaceId],
      ] as const;

      const managed = [...moved, [TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]] as const;
      const inWorkspace = sql`${ofReader} and organization_id = ${workspaceId}`;

      yield* expectTopicsFire(joinWorkspace(workspaceId, reader), membership);
      yield* expectTopicsFire(
        sql`update member set preferences = '{"theme":"dark"}'::jsonb where ${inWorkspace}`,
        [account],
      );
      yield* expectTopicsFire(
        sql`insert into user_pin (user_id, target_kind, target_id, pinned_at) values (${reader}, 'task', ${taskId}, now())`,
        [account],
      );

      yield* expectTopicsFire(joinManager(manager.id, reader), managed);
      yield* expectTopicsFire(sql`delete from manager_member where ${ofReader}`, managed);

      yield* expectTopicsFire(
        sql`insert into github_personal_token (user_id, key_version, sealed_data_key, sealed_token, hint, github_user_id, github_login, status, status_at, created_at) values (${reader}, 1, 'key', 'token', 'hint', '1', 'reader', 'verified', now(), now())`,
        moved,
      );
      yield* expectTopicsFire(
        sql`update github_personal_token set status_at = now() + interval '1 day' where ${ofReader}`,
        [account, inbox],
      );
      yield* expectTopicsFire(
        sql`update github_personal_token set status = 'rejected' where ${ofReader}`,
        moved,
      );

      yield* expectTopicsFire(
        sql`insert into github_repository_read (user_id, repository, readable, checked_at) values (${reader}, 'acme/relay', true, now())`,
        moved,
      );
      yield* expectTopicsFire(
        sql`update github_repository_read set readable = false where ${ofReader}`,
        moved,
      );

      yield* expectTopicsFire(leaveWorkspace(workspaceId, reader), membership);
    }),
  );
});
