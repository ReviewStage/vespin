import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import { readState } from "../../schemas/read-state.js";
import { task as taskTable } from "../../schemas/task.js";
import {
  deleteTask,
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openInboxItem,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  startTask,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { deleteConversations } from "../conversation-delete.js";
import { markTargetRead, markTargetUnread, readReadState } from "../read-state.js";
import { endVoiceCall, insertVoiceCall } from "../voice-calls.js";

const EARLIEST = new Date("2026-12-30T11:30:00Z");
const EARLIER = new Date("2026-12-30T12:00:00Z");
const LATER = new Date("2026-12-30T12:30:00Z");

const itemTarget = (id: string) => ({ kind: READ_STATE_TARGET.INBOX_ITEM, id }) as const;

const markedAmong = (itemIds: readonly string[]) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ id: readState.targetId, userId: readState.userId })
        .from(readState)
        .where(inArray(readState.targetId, [...itemIds])),
    ),
    (rows) => rows.map(({ id, userId }) => [id, userId]).toSorted(),
  );

const openScope = Effect.gen(function* () {
  const owner = yield* openAccount;
  const reader = yield* openAccount;
  const task = yield* startTask(owner, { name: UNTITLED_TASK_NAME });
  yield* joinWorkspace(task.workspaceId, reader);
  const agentId = yield* openTaskAgent(owner, task.workspaceId, task.id);

  return { owner, reader, workspaceId: task.workspaceId, taskId: task.id, agentId };
});

type Scope = Effect.Success<typeof openScope>;

const markedItem = (scope: Scope, taskId: string | null, agentId: string) =>
  Effect.gen(function* () {
    const id = yield* openInboxItem(scope.owner, scope.workspaceId, taskId, agentId, false);

    for (const userId of [scope.owner, scope.reader]) {
      yield* markTargetRead(yield* memberDb(userId), itemTarget(id), EARLIER);
    }

    return id;
  });

const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const [agent] = yield* Database.use((db) =>
      db
        .select({ id: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    return agent?.id ?? assert.fail("the agent has no conversation");
  });

const DELETIONS = {
  "discarding its agent": ({ owner, agentId }: Scope) => discardAgent(owner, agentId),
  "deleting its agent": ({ owner, agentId }: Scope) =>
    Effect.flatMap(memberDb(owner), (db) =>
      deleteAgent(db, agentId, {
        standsStopped: () => Effect.succeed(true),
        beforeDelete: () => Effect.void,
      }),
    ),
  "deleting its task": ({ owner, taskId }: Scope) => deleteTask(owner, taskId),
  "deleting its agent's conversation": ({ agentId }: Scope) =>
    Effect.flatMap(conversationOf(agentId), (id) => deleteConversations([id])),
  "ending a voice call on its blank agent": ({ owner, agentId }: Scope) =>
    Effect.gen(function* () {
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ descriptionSnapshot: null })
        .where(eq(agentTable.id, agentId));

      const call = yield* insertVoiceCall(yield* memberDb(owner), {
        liveSessionId: `live-${randomUUID()}`,
        agentId,
        voice: "marin",
        startedAt: EARLIER,
        leaseUntil: LATER,
      });

      yield* endVoiceCall(owner, call.id);
    }),
};

it.layer(getTestDB())("an Inbox item's marks in read_state", (it) => {
  it.effect.each(Object.entries(DELETIONS))(
    "%s deletes every reader's marks on it, and none on another item",
    ([, remove]) =>
      Effect.gen(function* () {
        const scope = yield* openScope;
        const onTask = yield* markedItem(scope, scope.taskId, scope.agentId);
        const offTask = yield* markedItem(scope, null, scope.agentId);
        const elsewhere = yield* startTask(scope.owner, { name: "Elsewhere" });
        const other = yield* openTaskAgent(scope.owner, elsewhere.workspaceId, elsewhere.id);
        const kept = yield* markedItem(scope, elsewhere.id, other);

        yield* remove(scope);

        assert.deepEqual(
          yield* markedAmong([onTask, offTask, kept]),
          [
            [kept, scope.owner],
            [kept, scope.reader],
          ].toSorted(),
        );
      }),
  );

  it.effect("a deletion refused to another member keeps the marks", () =>
    Effect.gen(function* () {
      const scope = yield* openScope;
      const item = yield* markedItem(scope, scope.taskId, scope.agentId);
      const outsider = yield* openAccount;

      assert.equal(yield* discardAgent(outsider, scope.agentId), false);
      assert.equal((yield* markedAmong([item])).length, 2);
    }),
  );

  it.effect("leaving takes the marks on a private manager's items, and no teammate's", () =>
    Effect.gen(function* () {
      const scope = yield* openScope;
      const manager = yield* openPrivateManager(scope.owner, scope.workspaceId);
      const task = yield* openPrivateTask(scope.owner, scope.workspaceId, manager.id, "Hiring");
      const agentId = yield* openTaskAgent(scope.owner, scope.workspaceId, task.id);
      const onManager = yield* markedItem(scope, null, manager.id);
      const onTask = yield* markedItem(scope, task.id, agentId);
      const shared = yield* markedItem(scope, scope.taskId, scope.agentId);

      yield* deletePersonalAgents(yield* memberDb(scope.owner));

      const marked = yield* markedAmong([onManager, onTask, shared]);
      assert.deepEqual(new Set(marked.map(([id]) => id)), new Set([shared]));
      assert.equal(
        (yield* Database.use((db) =>
          db.select({ id: taskTable.id }).from(taskTable).where(eq(taskTable.id, scope.taskId)),
        )).length,
        1,
      );
    }),
  );
});

const MIGRATION = "20261231180137_inbox_item_read_to_read_state";

const migrate = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* client.withTransaction(
    Effect.forEach(statements, (statement) => client.unsafe(statement), { discard: true }),
  );
});

const marksLogged = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  const [row] = yield* client<{ readonly n: number }>`
    select count(*)::int as n from sync_log where table_name = 'read_state'
  `;

  return row?.n ?? assert.fail("nothing was counted");
});

const markBefore = (
  itemId: string,
  userId: string,
  {
    readThrough,
    markedUnread,
  }: { readonly readThrough: Date | null; readonly markedUnread: boolean },
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    yield* client`
      insert into inbox_item_read (item_id, user_id, read_through, marked_unread)
      values (${itemId}, ${userId}, ${readThrough}, ${markedUnread})
      on conflict (item_id, user_id) do update
      set read_through = excluded.read_through, marked_unread = excluded.marked_unread
    `;
  });

const markOf = (userId: string, itemId: string) =>
  Effect.gen(function* () {
    const mark = yield* readReadState(yield* memberDb(userId), itemTarget(itemId));

    return [mark.readThrough, mark.markedUnread];
  });

it.layer(getTestDB())("the move of inbox_item_read", (it) => {
  it.effect(
    "copies each member's own mark without logging it, moves none back nor one set unread by hand, and changes nothing on a second run",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const scope = yield* openScope;
        const db = yield* memberDb(scope.owner);
        yield* client`drop trigger inbox_item_read_mirror on inbox_item_read`;

        const oldMark = (userId: string, readThrough: Date | null, markedUnread: boolean) =>
          Effect.gen(function* () {
            const id = yield* openInboxItem(
              userId,
              scope.workspaceId,
              scope.taskId,
              scope.agentId,
              false,
            );

            yield* markBefore(id, userId, { readThrough, markedUnread });

            return id;
          });

        const read = yield* oldMark(scope.owner, LATER, false);
        const unread = yield* oldMark(scope.owner, null, true);
        const behind = yield* oldMark(scope.owner, LATER, false);
        const ahead = yield* oldMark(scope.owner, EARLIER, false);
        const byHand = yield* oldMark(scope.owner, LATER, false);
        const readers = yield* oldMark(scope.reader, LATER, false);
        yield* markTargetRead(db, itemTarget(behind), EARLIER);
        yield* markTargetRead(db, itemTarget(ahead), LATER);
        yield* markTargetUnread(db, itemTarget(byHand), EARLIER);

        const marks = Effect.forEach([read, unread, behind, ahead, byHand, readers], (id) =>
          markOf(scope.owner, id),
        );

        const copied = [
          [LATER, false],
          [null, true],
          [LATER, false],
          [LATER, false],
          [EARLIER, true],
          [null, false],
        ];

        const before = yield* marksLogged;
        yield* migrate;
        assert.deepEqual(yield* marks, copied);
        assert.deepEqual(yield* markOf(scope.reader, readers), [LATER, false]);
        yield* migrate;
        assert.deepEqual(yield* marks, copied);
        assert.equal(yield* marksLogged, before);

        yield* markTargetRead(db, itemTarget(unread), LATER);
        yield* markTargetUnread(db, itemTarget(unread));
        assert.equal(yield* marksLogged, before + 2);
      }),
  );

  it.effect(
    "mirrors the previous release's reads, unreads and deletions, each its own member's",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const { owner, reader, workspaceId, taskId, agentId } = yield* openScope;
        const id = yield* openInboxItem(owner, workspaceId, taskId, agentId, false);
        const before = yield* marksLogged;

        yield* markBefore(id, owner, { readThrough: EARLIER, markedUnread: false });
        assert.deepEqual(yield* markOf(owner, id), [EARLIER, false]);
        assert.deepEqual(yield* markOf(reader, id), [null, false]);
        assert.equal(yield* marksLogged, before + 1);

        yield* markTargetRead(yield* memberDb(owner), itemTarget(id), LATER);
        yield* markBefore(id, owner, { readThrough: EARLIER, markedUnread: false });
        assert.deepEqual(yield* markOf(owner, id), [LATER, false]);

        yield* markBefore(id, owner, { readThrough: EARLIER, markedUnread: true });
        assert.deepEqual(yield* markOf(owner, id), [LATER, true]);

        yield* markBefore(id, owner, { readThrough: EARLIEST, markedUnread: true });
        assert.deepEqual(yield* markOf(owner, id), [EARLIEST, true]);

        yield* markBefore(id, owner, { readThrough: LATER, markedUnread: false });
        assert.deepEqual(yield* markOf(owner, id), [LATER, false]);

        yield* markTargetRead(yield* memberDb(reader), itemTarget(id), EARLIER);
        yield* markBefore(id, reader, { readThrough: null, markedUnread: true });
        assert.deepEqual(yield* markOf(reader, id), [EARLIER, true]);

        yield* markBefore(id, reader, { readThrough: LATER, markedUnread: false });
        assert.deepEqual(yield* markOf(reader, id), [LATER, false]);

        const seen = yield* openInboxItem(owner, workspaceId, taskId, agentId, false);
        yield* markBefore(seen, owner, { readThrough: EARLIEST, markedUnread: false });
        yield* markTargetUnread(yield* memberDb(owner), itemTarget(seen));
        yield* markBefore(seen, owner, { readThrough: LATER, markedUnread: false });
        assert.deepEqual(yield* markOf(owner, seen), [LATER, true]);

        yield* client`delete from inbox_item where id = ${id}`;
        assert.deepEqual(yield* markedAmong([id]), []);
      }),
  );
});
