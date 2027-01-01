import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { TASK_SECTION_WRITE, type TaskSectionWrite } from "@repo/features/task-section-wire";
import { UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { describe } from "vitest";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { organization } from "../../schemas/auth.js";
import { sectionEntry } from "../../schemas/task-section.js";
import { SECTION_ENTRY_TARGET, type SectionEntryTargetKind } from "../../storage-vocabulary.js";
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
import { deleteAgent, discardAgent } from "../agent-store.js";
import { deleteTaskSectionIn, listTaskSections, writeTaskSections } from "../task-section-store.js";
import { endVoiceCall, insertVoiceCall } from "../voice-calls.js";

const { TASK, AGENT } = SECTION_ENTRY_TARGET;

const STOPPED = { standsStopped: () => Effect.succeed(true), beforeDelete: () => Effect.void };

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);

  return { owner, teammate, workspace };
});

const openTaskTarget = (owner: string, organizationId: string) =>
  Effect.map(createTask(owner, { organizationId, name: "Invitations" }), ({ id }) => id);

const openManagerTarget = (owner: string, workspace: string) =>
  Effect.map(openManagerAgent(owner, workspace), ({ id }) => id);

const write = (userId: string, asked: TaskSectionWrite) =>
  Effect.gen(function* () {
    return Option.isSome(yield* writeTaskSections(yield* memberDb(userId), asked));
  });

const openSection = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const id = randomUUID();

    expect(
      yield* write(userId, { kind: TASK_SECTION_WRITE.CREATE, id, workspaceId, title: "Launch" }),
    ).toBe(true);

    return id;
  });

const place = (
  userId: string,
  kind: SectionEntryTargetKind,
  targetId: string,
  sectionId: string | null,
  position?: string,
) => {
  const put = { sectionId, ...(position === undefined ? undefined : { position }) };

  return write(
    userId,
    kind === TASK
      ? { kind: TASK_SECTION_WRITE.PLACE, taskId: targetId, ...put }
      : { kind: TASK_SECTION_WRITE.PLACE_AGENT, agentId: targetId, ...put },
  );
};

const listed = (userId: string) =>
  Effect.gen(function* () {
    const { entries, agentEntries } = yield* listTaskSections(yield* memberDb(userId));

    return [
      ...entries.map(({ taskId, ...entry }) => ({ kind: TASK, id: taskId, ...entry })),
      ...agentEntries.map(({ agentId, ...entry }) => ({ kind: AGENT, id: agentId, ...entry })),
    ];
  });

const rowsOn = (...targetIds: readonly string[]) =>
  Database.use((db) =>
    db
      .select({ id: sectionEntry.targetId, userId: sectionEntry.userId })
      .from(sectionEntry)
      .where(inArray(sectionEntry.targetId, [...targetIds])),
  );

it.layer(getTestDB())("the one section entry table", (it) => {
  describe.each([
    ["a task", TASK, openTaskTarget],
    ["an agent", AGENT, openManagerTarget],
  ] as const)("holding %s", (_name, kind, openTarget) => {
    it.effect("adds it, reorders it, moves it to another section, and removes it", () =>
      Effect.gen(function* () {
        const { owner, workspace } = yield* openTeam;
        const id = yield* openTarget(owner, workspace);
        const first = yield* openSection(owner, workspace);
        const second = yield* openSection(owner, workspace);

        yield* TestClock.setTime(1_000);
        expect(yield* place(owner, kind, id, first)).toBe(true);
        expect(yield* listed(owner)).toEqual([{ kind, id, sectionId: first, addedAt: 1_000 }]);

        yield* TestClock.setTime(2_000);
        expect(yield* place(owner, kind, id, first, "a1")).toBe(true);
        expect(yield* listed(owner)).toEqual([
          { kind, id, sectionId: first, position: "a1", addedAt: 1_000 },
        ]);

        expect(yield* place(owner, kind, id, second, "a2")).toBe(true);
        expect(yield* listed(owner)).toEqual([
          { kind, id, sectionId: second, position: "a2", addedAt: 2_000 },
        ]);

        expect(yield* place(owner, kind, id, null)).toBe(true);
        expect(yield* listed(owner)).toEqual([]);
      }),
    );

    it.effect("keeps each account's placement of it apart", () =>
      Effect.gen(function* () {
        const { owner, teammate, workspace } = yield* openTeam;
        const id = yield* openTarget(owner, workspace);
        const owners = yield* openSection(owner, workspace);
        const teammates = yield* openSection(teammate, workspace);
        yield* place(owner, kind, id, owners, "a1");
        const before = yield* listed(owner);

        expect(yield* listed(teammate)).toEqual([]);
        expect(yield* place(teammate, kind, id, owners)).toBe(false);
        yield* place(teammate, kind, id, teammates, "a9");
        yield* place(teammate, kind, id, null);

        expect(yield* listed(owner)).toEqual(before);
        expect(yield* rowsOn(id)).toEqual([{ id, userId: owner }]);
      }),
    );

    it.effect("lets it go with its section, or with the section's workspace", () =>
      Effect.gen(function* () {
        const { owner, workspace } = yield* openTeam;
        const id = yield* openTarget(owner, workspace);
        const section = yield* openSection(owner, workspace);
        yield* place(owner, kind, id, section);
        const deleted = yield* deleteTaskSectionIn(yield* memberDb(owner), workspace, section);

        expect(Option.map(deleted, ({ returnedTasks }) => returnedTasks)).toEqual(
          Option.some(kind === TASK ? 1 : 0),
        );
        expect(yield* rowsOn(id)).toEqual([]);

        yield* place(owner, kind, id, yield* openSection(owner, workspace));
        expect(yield* rowsOn(id)).toHaveLength(1);
        yield* Database.use((db) => db.delete(organization).where(eq(organization.id, workspace)));
        expect(yield* rowsOn(id)).toEqual([]);
      }),
    );
  });

  it.effect("a deleted task takes everyone's entries for it and its agents, and no other's", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspace } = yield* openTeam;
      const gone = yield* openTaskTarget(owner, workspace);
      const kept = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openTaskAgent(owner, workspace, gone);

      for (const userId of [owner, teammate]) {
        const section = yield* openSection(userId, workspace);
        yield* place(userId, TASK, gone, section);
        yield* place(userId, AGENT, agentId, section);
        yield* place(userId, TASK, kept, section);
      }

      expect(yield* rowsOn(gone, agentId)).toHaveLength(4);
      yield* deleteTask(owner, gone);

      expect(yield* rowsOn(gone, agentId)).toEqual([]);
      expect(yield* rowsOn(kept)).toHaveLength(2);
    }),
  );

  it.effect("a deleted or discarded agent takes its entries, and no other agent's", () =>
    Effect.gen(function* () {
      const { owner, workspace } = yield* openTeam;
      const deleted = yield* openManagerTarget(owner, workspace);
      const discarded = yield* openManagerTarget(owner, workspace);
      const kept = yield* openManagerTarget(owner, workspace);
      const section = yield* openSection(owner, workspace);

      for (const id of [deleted, discarded, kept]) yield* place(owner, AGENT, id, section);

      yield* deleteAgent(yield* memberDb(owner), deleted, STOPPED);
      expect(yield* discardAgent(owner, discarded)).toBe(true);

      expect(yield* rowsOn(deleted, discarded, kept)).toEqual([{ id: kept, userId: owner }]);
    }),
  );

  it.effect("a voice call ended unspoken takes its blank agent's and empty task's entries", () =>
    Effect.gen(function* () {
      const { owner, workspace } = yield* openTeam;

      const { id: taskId } = yield* createTask(owner, {
        organizationId: workspace,
        name: UNTITLED_TASK_NAME,
      });

      const agentId = yield* openTaskAgent(owner, workspace, taskId);
      const section = yield* openSection(owner, workspace);
      yield* place(owner, TASK, taskId, section);
      yield* place(owner, AGENT, agentId, section);

      const call = yield* insertVoiceCall(yield* memberDb(owner), {
        liveSessionId: `live-${randomUUID()}`,
        agentId,
        voice: "marin",
        startedAt: new Date(0),
        leaseUntil: new Date(60_000),
      });

      expect(yield* rowsOn(taskId, agentId)).toHaveLength(2);
      expect(yield* endVoiceCall(owner, call.id)).toBe(true);
      expect(yield* rowsOn(taskId, agentId)).toEqual([]);
    }),
  );

  it.effect(
    "an account's private Manager takes its own entries, its tasks' and their agents'",
    () =>
      Effect.gen(function* () {
        const { owner, workspace } = yield* openTeam;
        const manager = yield* openPrivateManager(owner, workspace);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Payroll",
          managerAgentId: manager.id,
        });

        const agentId = yield* openTaskAgent(owner, workspace, taskId);
        const shared = yield* openTaskTarget(owner, workspace);
        const section = yield* openSection(owner, workspace);
        yield* place(owner, AGENT, manager.id, section);
        yield* place(owner, TASK, taskId, section);
        yield* place(owner, AGENT, agentId, section);
        yield* place(owner, TASK, shared, section);
        expect(yield* rowsOn(manager.id, taskId, agentId, shared)).toHaveLength(4);

        yield* deletePersonalAgents(yield* memberDb(owner));

        expect(yield* rowsOn(manager.id, taskId, agentId, shared)).toEqual([
          { id: shared, userId: owner },
        ]);
      }),
  );
});

const MIGRATION = "20261231182040_section_entry";

const BACKFILL = 'INSERT INTO "section_entry"';

it.layer(getTestDB())("the move from task_section_entry and agent_section_entry", (it) => {
  it.effect("copies every row once, and carries the previous release's writes across", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { owner, workspace } = yield* openTeam;
      const taskId = yield* openTaskTarget(owner, workspace);
      const agentId = yield* openManagerTarget(owner, workspace);
      const first = yield* openSection(owner, workspace);
      const second = yield* openSection(owner, workspace);

      const both = (sectionId: string, position?: string) =>
        [
          { kind: TASK, id: taskId },
          { kind: AGENT, id: agentId },
        ].map((target) => ({
          ...target,
          sectionId,
          ...(position === undefined ? undefined : { position }),
          addedAt: 0,
        }));

      yield* sql`insert into task_section_entry (user_id, task_id, section_id, added_at) values (${owner}, ${taskId}, ${first}, 'epoch')`;
      yield* sql`insert into agent_section_entry (user_id, agent_id, section_id, added_at) values (${owner}, ${agentId}, ${first}, 'epoch')`;
      expect(yield* listed(owner)).toEqual(both(first));

      yield* sql`update task_section_entry set position = 'a1' where user_id = ${owner}`;
      yield* sql`update agent_section_entry set position = 'a1' where user_id = ${owner}`;
      expect(yield* listed(owner)).toEqual(both(first, "a1"));

      yield* Database.use((db) =>
        db
          .delete(sectionEntry)
          .where(and(eq(sectionEntry.userId, owner), eq(sectionEntry.sectionId, first))),
      );

      const backfill = (yield* migrationStatements(MIGRATION)).filter((statement) =>
        statement.startsWith(BACKFILL),
      );

      expect(backfill).toHaveLength(2);

      for (const statement of [...backfill, ...backfill]) yield* sql.unsafe(statement);
      expect(yield* listed(owner)).toEqual(both(first, "a1"));

      yield* place(owner, TASK, taskId, second);
      yield* sql`delete from task_section_entry where user_id = ${owner}`;
      yield* sql`delete from agent_section_entry where user_id = ${owner}`;
      expect(yield* listed(owner)).toEqual([
        { kind: TASK, id: taskId, sectionId: second, addedAt: 0 },
      ]);
    }),
  );
});
