import { expect, it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { describe } from "vitest";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { follower } from "../../schemas/follower.js";
import { FOLLOWER_TARGET, type FollowerTargetKind } from "../../storage-vocabulary.js";
import {
  createTask,
  deleteTask,
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openPrivateManager,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import { followAgent, setAgentFollowerMachines, unfollowAgent } from "../agent-follower-store.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { findFollowedInWorkspace } from "../follower-rows.js";
import { followTask, setFollowerMachines, unfollowTask } from "../task-follower-store.js";

const { TASK, AGENT } = FOLLOWER_TARGET;

const STOPPED = { standsStopped: () => Effect.succeed(true), beforeDelete: () => Effect.void };

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const stranger = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  yield* openWorkspace(stranger);

  return { owner, teammate, stranger, workspace };
});

const openTaskTarget = (owner: string, organizationId: string) =>
  Effect.map(createTask(owner, { organizationId, name: "Invitations" }), ({ id }) => id);

const openManagerTarget = (owner: string, workspace: string) =>
  Effect.map(openManagerAgent(owner, workspace), ({ id }) => id);

const openStandaloneTarget = (owner: string, workspace: string) =>
  Effect.gen(function* () {
    const id = yield* openManagerTarget(owner, workspace);
    yield* Database.use((db) =>
      db.update(agentTable).set({ kind: AGENT_KIND.CODER }).where(eq(agentTable.id, id)),
    );

    return id;
  });

const switchesOf = (
  written: Option.Option<{
    readonly followers: readonly { readonly userId: string; readonly machines: boolean }[];
  }>,
) =>
  Option.map(written, ({ followers }) =>
    Object.fromEntries(followers.map(({ userId, machines }) => [userId, machines])),
  );

const follow = (userId: string, kind: FollowerTargetKind, id: string, followerId: string) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);

    return kind === TASK
      ? switchesOf(yield* followTask(db, { taskId: id, followerId, machines: false }))
      : switchesOf(yield* followAgent(db, { agentId: id, followerId, machines: false }));
  });

const switchMachines = (userId: string, kind: FollowerTargetKind, id: string, machines: boolean) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);

    return kind === TASK
      ? switchesOf(yield* setFollowerMachines(db, id, machines))
      : switchesOf(yield* setAgentFollowerMachines(db, id, machines));
  });

const unfollow = (userId: string, kind: FollowerTargetKind, id: string, followerId: string) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);

    return kind === TASK
      ? switchesOf(yield* unfollowTask(db, id, followerId))
      : switchesOf(yield* unfollowAgent(db, id, followerId));
  });

const rowsOn = (...targetIds: readonly string[]) =>
  Database.use((db) =>
    db
      .select({ kind: follower.targetKind, id: follower.targetId, userId: follower.userId })
      .from(follower)
      .where(inArray(follower.targetId, [...targetIds])),
  );

it.layer(getTestDB())("the one follower table", (it) => {
  describe.each([
    ["a task", TASK, openTaskTarget],
    ["a Manager", AGENT, openManagerTarget],
    ["a standalone agent", AGENT, openStandaloneTarget],
  ] as const)("on %s", (_name, kind, openTarget) => {
    it.effect("a teammate follows, switches their machines on and off, and unfollows", () =>
      Effect.gen(function* () {
        const { owner, teammate, workspace } = yield* openTeam;
        const id = yield* openTarget(owner, workspace);

        expect(yield* follow(owner, kind, id, teammate)).toEqual(
          Option.some({
            [owner]: true,
            [teammate]: false,
          }),
        );
        expect(yield* switchMachines(teammate, kind, id, true)).toEqual(
          Option.some({
            [owner]: true,
            [teammate]: true,
          }),
        );
        expect(yield* follow(owner, kind, id, teammate)).toEqual(
          Option.some({
            [owner]: true,
            [teammate]: true,
          }),
        );
        expect(yield* switchMachines(teammate, kind, id, false)).toEqual(
          Option.some({
            [owner]: true,
            [teammate]: false,
          }),
        );
        expect(yield* unfollow(owner, kind, id, teammate)).toEqual(Option.some({ [owner]: true }));
      }),
    );

    it.effect("an account outside its workspace neither follows, switches, nor removes", () =>
      Effect.gen(function* () {
        const { owner, teammate, stranger, workspace } = yield* openTeam;
        const id = yield* openTarget(owner, workspace);
        yield* follow(owner, kind, id, teammate);
        const before = yield* rowsOn(id);

        expect(yield* follow(stranger, kind, id, stranger)).toEqual(Option.none());
        expect(yield* follow(owner, kind, id, stranger)).toEqual(Option.none());
        expect(yield* switchMachines(stranger, kind, id, true)).toEqual(Option.none());
        expect(yield* unfollow(stranger, kind, id, teammate)).toEqual(Option.none());
        expect(yield* rowsOn(id)).toEqual(before);
      }),
    );
  });

  it.effect("a deleted task takes its followers and its agents', and no other task's", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspace } = yield* openTeam;
      const gone = yield* openTaskTarget(owner, workspace);
      const kept = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openTaskAgent(owner, workspace, gone);
      yield* follow(owner, TASK, gone, teammate);
      yield* follow(owner, TASK, kept, teammate);
      yield* Database.use((db) =>
        db.insert(follower).values({ targetKind: AGENT, targetId: agentId, userId: teammate }),
      );
      const standing = yield* rowsOn(kept);

      yield* deleteTask(owner, gone);

      expect(yield* rowsOn(gone, agentId)).toEqual([]);
      expect(yield* rowsOn(kept)).toEqual(standing);
      expect(standing).toHaveLength(2);
    }),
  );

  it.effect("a deleted or discarded agent takes its followers, and no other agent's", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspace } = yield* openTeam;
      const deleted = yield* openManagerTarget(owner, workspace);
      const discarded = yield* openStandaloneTarget(owner, workspace);
      const kept = yield* openManagerTarget(owner, workspace);

      for (const id of [deleted, discarded, kept]) yield* follow(owner, AGENT, id, teammate);

      yield* deleteAgent(yield* memberDb(owner), deleted, STOPPED);
      yield* discardAgent(owner, discarded);

      expect(yield* rowsOn(deleted, discarded, kept)).toEqual([
        { kind: AGENT, id: kept, userId: teammate },
      ]);
    }),
  );

  it.effect("an account's own private Manager and its tasks take their followers with them", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspace } = yield* openTeam;
      const manager = yield* openPrivateManager(owner, workspace);

      const { id: taskId } = yield* createTask(owner, {
        organizationId: workspace,
        name: "Payroll",
        managerAgentId: manager.id,
      });

      const shared = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openTaskAgent(owner, workspace, taskId);

      yield* Database.use((db) =>
        db.insert(follower).values(
          [manager.id, agentId].map((targetId) => ({
            targetKind: AGENT,
            targetId,
            userId: teammate,
          })),
        ),
      );
      expect((yield* rowsOn(manager.id, taskId, agentId)).length).toBeGreaterThan(2);

      yield* deletePersonalAgents(yield* memberDb(owner));

      expect(yield* rowsOn(manager.id, taskId, agentId)).toEqual([]);
      expect(yield* rowsOn(shared)).toEqual([{ kind: TASK, id: shared, userId: owner }]);
    }),
  );

  it.effect("a workspace's followed tasks and agents are its own alone", () =>
    Effect.gen(function* () {
      const { owner, teammate, stranger, workspace } = yield* openTeam;
      const elsewhere = yield* openWorkspace(stranger);
      yield* openTaskTarget(stranger, elsewhere);
      const taskId = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openManagerTarget(owner, workspace);
      yield* openManagerTarget(owner, workspace);
      yield* follow(owner, AGENT, agentId, teammate);

      expect(
        new Map(
          (yield* findFollowedInWorkspace(workspace)).map((row) => [row.targetId, row.targetKind]),
        ),
      ).toEqual(
        new Map<string, FollowerTargetKind>([
          [taskId, TASK],
          [agentId, AGENT],
        ]),
      );
    }),
  );
});

const MIGRATION = "20261231175701_follower";

const BACKFILL = 'INSERT INTO "follower"';

it.layer(getTestDB())("the move from task_follower and agent_follower", (it) => {
  it.effect("copies every row once, and carries the previous release's writes across", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { owner, teammate, workspace } = yield* openTeam;
      const taskId = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openManagerTarget(owner, workspace);

      const switches = Database.use((db) =>
        db
          .select({ kind: follower.targetKind, machines: follower.machines })
          .from(follower)
          .where(and(inArray(follower.targetId, [taskId, agentId]), eq(follower.userId, teammate)))
          .orderBy(follower.targetKind),
      );

      const both = (machines: boolean) => [
        { kind: AGENT, machines },
        { kind: TASK, machines },
      ];

      yield* sql`insert into task_follower (task_id, user_id, machines) values (${taskId}, ${teammate}, false)`;
      yield* sql`insert into agent_follower (agent_id, user_id, machines) values (${agentId}, ${teammate}, false)`;
      expect(yield* switches).toEqual(both(false));

      yield* sql`update task_follower set machines = true where task_id = ${taskId}`;
      yield* sql`update agent_follower set machines = true where agent_id = ${agentId}`;
      expect(yield* switches).toEqual(both(true));

      yield* Database.use((db) =>
        db.delete(follower).where(inArray(follower.targetId, [taskId, agentId])),
      );

      const backfill = (yield* migrationStatements(MIGRATION)).filter((statement) =>
        statement.trim().startsWith(BACKFILL),
      );

      expect(backfill).toHaveLength(2);

      for (const statement of [...backfill, ...backfill]) yield* sql.unsafe(statement);
      expect(yield* switches).toEqual(both(true));

      yield* sql`delete from task_follower where task_id = ${taskId}`;
      yield* sql`delete from agent_follower where agent_id = ${agentId}`;
      expect(yield* switches).toEqual([]);
    }),
  );
});
