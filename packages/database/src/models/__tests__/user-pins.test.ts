import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { asc, eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { userPin } from "../../schemas/user-pin.js";
import {
  createTask,
  deleteTask,
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { USER_PIN_TARGET } from "../../user-pin-vocabulary.js";
import { deletePersonalAgents } from "../account-leaving.js";
import { deleteAgent, discardAgent, pinAgentCommitted } from "../agent-store.js";
import { deleteWorkspaceRows } from "../organization-store.js";
import { listTasks } from "../task-store.js";
import { endVoiceCall, insertVoiceCall } from "../voice-calls.js";

const DROP_MIGRATION = "20270102055432_drop_task_pin_and_agent_pin";
const STOPPED = { standsStopped: () => Effect.succeed(true), beforeDelete: () => Effect.void };
const { TASK, AGENT } = USER_PIN_TARGET;

const pinsOf = (userId: string) =>
  Database.use((db) =>
    db
      .select({ kind: userPin.targetKind, id: userPin.targetId, position: userPin.position })
      .from(userPin)
      .where(eq(userPin.userId, userId))
      .orderBy(asc(userPin.position)),
  );

const pinTask = (userId: string, taskId: string, pinPosition: string) =>
  updateTask(userId, taskId, { pinned: true, pinPosition });

const pinAgent = (userId: string, agentId: string, position?: string, pinned = true) =>
  Effect.flatMap(memberDb(userId), (db) => pinAgentCommitted(db, agentId, pinned, position));

const openPinned = Effect.gen(function* () {
  const dean = yield* openAccount;
  const charles = yield* openAccount;
  const workspace = yield* openWorkspace(dean);
  yield* joinWorkspace(workspace, charles);
  const { id: taskId } = yield* createTask(dean, { organizationId: workspace, name: "Billing" });
  const { id: keptTask } = yield* createTask(dean, { organizationId: workspace, name: "Invites" });
  const agentId = yield* openTaskAgent(dean, workspace, taskId);
  const keptAgent = yield* openTaskAgent(dean, workspace, keptTask);

  for (const userId of [dean, charles]) {
    yield* pinTask(userId, taskId, "a1");
    yield* pinAgent(userId, agentId, "a2");
    yield* pinTask(userId, keptTask, "a3");
    yield* pinAgent(userId, keptAgent, "a4");
  }

  const kept = [
    { kind: TASK, id: keptTask, position: "a3" },
    { kind: AGENT, id: keptAgent, position: "a4" },
  ];

  return { dean, charles, workspace, taskId, agentId, kept };
});

it.layer(getTestDB())("a member's pins", (it) => {
  it.effect("keep a task and an agent, move each, and let each go", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const workspace = yield* openWorkspace(dean);

      const { id: taskId } = yield* createTask(dean, {
        organizationId: workspace,
        name: "Billing",
      });

      const agentId = yield* openTaskAgent(dean, workspace, taskId);

      const listed = Effect.map(Effect.flatMap(memberDb(dean), listTasks), (tasks) => {
        const found = tasks.find(({ id }) => id === taskId);

        return [found?.pinnedAt, found?.pinPosition];
      });

      yield* TestClock.setTime(1_000);
      yield* updateTask(dean, taskId, { pinned: true });
      yield* pinAgent(dean, agentId);
      assert.deepEqual(yield* listed, [1_000, undefined]);
      assert.equal((yield* pinsOf(dean)).length, 2);

      yield* TestClock.setTime(2_000);
      yield* pinTask(dean, taskId, "a2");
      yield* pinAgent(dean, agentId, "a1");
      assert.deepEqual(yield* listed, [1_000, "a2"], "a move keeps when it was pinned");
      assert.deepEqual(yield* pinsOf(dean), [
        { kind: AGENT, id: agentId, position: "a1" },
        { kind: TASK, id: taskId, position: "a2" },
      ]);

      yield* updateTask(dean, taskId, { pinned: false });
      assert.deepEqual(yield* listed, [undefined, undefined]);
      assert.deepEqual(yield* pinsOf(dean), [{ kind: AGENT, id: agentId, position: "a1" }]);
      yield* pinAgent(dean, agentId, undefined, false);
      assert.deepEqual(yield* pinsOf(dean), []);
    }),
  );

  it.effect("are neither read nor changed by a teammate or an outsider", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId, agentId } = yield* openPinned;
      const outsider = yield* openAccount;
      const before = yield* pinsOf(dean);

      yield* pinTask(charles, taskId, "z1");
      yield* pinAgent(charles, agentId, "z2");
      yield* updateTask(charles, taskId, { pinned: false });
      yield* pinAgent(charles, agentId, undefined, false);
      assert.ok(Option.isNone(yield* pinAgent(outsider, agentId, "z3")));
      assert.ok(Option.isNone(yield* pinAgent(outsider, agentId, undefined, false)));
      yield* Effect.exit(updateTask(outsider, taskId, { pinned: true }));

      assert.deepEqual(yield* pinsOf(dean), before);
      assert.deepEqual(yield* pinsOf(outsider), []);

      const seen = yield* Effect.flatMap(memberDb(charles), listTasks);
      assert.equal(seen.find(({ id }) => id === taskId)?.pinnedAt, undefined);
    }),
  );

  it.effect("on a deleted task and its agents go with it, everyone's, and no others", () =>
    Effect.gen(function* () {
      const { dean, charles, taskId, kept } = yield* openPinned;
      assert.ok(yield* deleteTask(dean, taskId));

      assert.deepEqual(yield* pinsOf(dean), kept);
      assert.deepEqual(yield* pinsOf(charles), kept);
    }),
  );

  it.effect("on an agent deleted or discarded go with it, and its task's stay", () =>
    Effect.gen(function* () {
      const { dean, charles, workspace, taskId, agentId, kept } = yield* openPinned;
      const spare = yield* openTaskAgent(dean, workspace, taskId);
      yield* pinAgent(charles, spare, "a0");
      const left = [{ kind: TASK, id: taskId, position: "a1" }, ...kept];

      assert.ok(Option.isSome(yield* deleteAgent(yield* memberDb(dean), agentId, STOPPED)));
      assert.ok(yield* discardAgent(dean, spare));

      assert.deepEqual(yield* pinsOf(dean), left);
      assert.deepEqual(yield* pinsOf(charles), left);
    }),
  );

  it.effect("in a deleted workspace go with it, and another workspace's stay", () =>
    Effect.gen(function* () {
      const { dean, charles, workspace } = yield* openPinned;
      const elsewhere = yield* openWorkspace(dean);
      const { id } = yield* createTask(dean, { organizationId: elsewhere, name: "Elsewhere" });
      yield* pinTask(dean, id, "a1");

      yield* deleteWorkspaceRows(yield* workspaceDb(dean, workspace, WORKSPACE_ROLE.OWNER));

      assert.deepEqual(yield* pinsOf(dean), [{ kind: TASK, id, position: "a1" }]);
      assert.deepEqual(yield* pinsOf(charles), []);
    }),
  );

  it.effect("on what a leaving account alone held go with it", () =>
    Effect.gen(function* () {
      const { dean, workspace } = yield* openPinned;
      const before = yield* pinsOf(dean);
      const manager = yield* openPrivateManager(dean, workspace);
      const secret = yield* openPrivateTask(dean, workspace, manager.id, "Private work");
      const worker = yield* openTaskAgent(dean, workspace, secret.id);
      yield* pinAgent(dean, manager.id, "b1");
      yield* pinTask(dean, secret.id, "b2");
      yield* pinAgent(dean, worker, "b3");
      assert.equal((yield* pinsOf(dean)).length, before.length + 3);

      yield* deletePersonalAgents(yield* memberDb(dean));

      assert.deepEqual(yield* pinsOf(dean), before);
    }),
  );

  it.effect("on a voice call's blank agent and empty task go as the call ends", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const organizationId = yield* openWorkspace(dean);
      const { id: taskId } = yield* createTask(dean, { organizationId, name: UNTITLED_TASK_NAME });
      const agentId = yield* openTaskAgent(dean, organizationId, taskId);
      yield* Database.use((db) =>
        db.update(agentTable).set({ repository: null }).where(eq(agentTable.id, agentId)),
      );
      yield* pinTask(dean, taskId, "a1");
      yield* pinAgent(dean, agentId, "a2");
      yield* TestClock.setTime(10_000);

      const call = yield* insertVoiceCall(yield* memberDb(dean), {
        liveSessionId: "live-pinned",
        agentId,
        voice: "marin",
        startedAt: new Date(10_000),
        leaseUntil: new Date(70_000),
      });

      assert.ok(yield* endVoiceCall(dean, call.id));
      assert.deepEqual(yield* pinsOf(dean), []);
    }),
  );

  it.effect("outlive the two old tables, whichever of them a database still has", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const { dean } = yield* openPinned;
      const before = yield* pinsOf(dean);
      const drop = yield* migrationStatements(DROP_MIGRATION);

      for (const standing of [[], ["task_pin"], ["agent_pin"], ["task_pin", "agent_pin"]]) {
        for (const table of standing) {
          yield* client`create table ${client(table)} (user_id text references "user" (id))`;
        }

        for (const statement of drop) yield* client.unsafe(statement);

        const left =
          yield* client`select tablename from pg_tables where tablename in ('task_pin', 'agent_pin')`;

        assert.deepEqual(left, [], `with ${standing.join(" and ") || "neither"} standing`);
      }

      assert.deepEqual(yield* pinsOf(dean), before);
    }),
  );

  it.effect("hold a task or an agent and nothing else", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;

      const written = yield* Effect.exit(
        Database.use((db) =>
          db.insert(userPin).values({
            userId: dean,
            targetKind: sql`'repository'`,
            targetId: sql`gen_random_uuid()`,
            pinnedAt: new Date(0),
          }),
        ),
      );

      assert.equal(written._tag, "Failure");
    }),
  );
});
