import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import { readState } from "../../schemas/read-state.js";
import {
  deleteTask,
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import { markAgentRead, markAgentSeen, markAgentUnread } from "../agent-chat-reads.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { endVoiceCall, insertVoiceCall } from "../voice-calls.js";

const MIGRATION = "20261231180014_agent_read_undeclare";

const EARLIER = new Date("2026-12-30T12:00:00Z");
const BETWEEN = new Date("2026-12-30T12:15:00Z");
const LATER = new Date("2026-12-30T12:30:00Z");

const loggedMarks = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;

  return yield* client`select txid from sync_log where table_name = 'read_state'`;
});

const marksOn = (agentIds: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({
        userId: readState.userId,
        agentId: readState.targetId,
        readThrough: readState.readThrough,
        markedUnread: readState.markedUnread,
      })
      .from(readState)
      .where(
        and(
          eq(readState.targetKind, READ_STATE_TARGET.AGENT),
          inArray(readState.targetId, [...agentIds]),
        ),
      );

    return new Map(
      rows.map((row) => [`${row.userId} ${row.agentId}`, [row.readThrough, row.markedUnread]]),
    );
  });

interface Team {
  readonly owner: string;
  readonly teammate: string;
  readonly workspaceId: string;
}

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);

  return { owner, teammate, workspaceId } satisfies Team;
});

const taskOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ taskId: agentTable.taskId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return row?.taskId ?? (yield* Effect.die("the agent is on no task"));
  });

const stopped = {
  standsStopped: () => Effect.succeed(true),
  beforeDelete: () => Effect.void,
};

const DELETES = [
  [
    "a start undone",
    ({ owner, workspaceId }: Team) =>
      Effect.map(openAgentOnOwnTask(owner, workspaceId), (agentId) => ({
        agentIds: [agentId],
        remove: Effect.asVoid(discardAgent(owner, agentId)),
      })),
  ],
  [
    "the agent's own delete",
    ({ owner, workspaceId }: Team) =>
      Effect.map(openAgentOnOwnTask(owner, workspaceId), (agentId) => ({
        agentIds: [agentId],
        remove: Effect.flatMap(memberDb(owner), (db) =>
          Effect.asVoid(deleteAgent(db, agentId, stopped)),
        ),
      })),
  ],
  [
    "its task's delete",
    ({ owner, workspaceId }: Team) =>
      Effect.gen(function* () {
        const first = yield* openAgentOnOwnTask(owner, workspaceId);
        const taskId = yield* taskOf(first);
        const second = yield* openTaskAgent(owner, workspaceId, taskId);

        return { agentIds: [first, second], remove: Effect.asVoid(deleteTask(owner, taskId)) };
      }),
  ],
  [
    "a voice call that said nothing",
    ({ owner, workspaceId }: Team) =>
      Effect.gen(function* () {
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

        const call = yield* insertVoiceCall(yield* memberDb(owner), {
          liveSessionId: `live-${randomUUID()}`,
          agentId,
          voice: "marin",
          startedAt: EARLIER,
          leaseUntil: LATER,
        });

        return { agentIds: [agentId], remove: Effect.asVoid(endVoiceCall(owner, call.id)) };
      }),
  ],
  [
    "its owner's account leaving",
    ({ owner, workspaceId }: Team) =>
      Effect.gen(function* () {
        const manager = yield* openPrivateManager(owner, workspaceId);
        const task = yield* openPrivateTask(owner, workspaceId, manager.id, "Private work");
        const worker = yield* openTaskAgent(owner, workspaceId, task.id);

        return {
          agentIds: [manager.id, worker],
          remove: Effect.flatMap(memberDb(owner), deletePersonalAgents),
        };
      }),
  ],
] as const;

it.layer(getTestDB())("a member's mark of an agent's chat", (it) => {
  it.effect("moves with their own looks alone, and stays unread until they open the chat", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspaceId } = yield* openTeam;
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      const reader = yield* memberDb(owner);
      const other = yield* memberDb(teammate);
      const marks = marksOn([agentId]);

      yield* markAgentRead(other, agentId, EARLIER);
      yield* markAgentRead(reader, agentId, LATER);
      yield* markAgentUnread(reader, agentId, EARLIER);
      yield* markAgentSeen(reader, agentId, LATER);
      const seen = yield* marks;
      yield* markAgentRead(reader, agentId, EARLIER);

      expect(seen).toEqual(
        new Map([
          [`${owner} ${agentId}`, [LATER, true]],
          [`${teammate} ${agentId}`, [EARLIER, false]],
        ]),
      );
      expect((yield* marks).get(`${owner} ${agentId}`)).toEqual([LATER, false]);
    }),
  );

  it.effect.each(DELETES)("goes with the agent, every member's: %s", ([, open]) =>
    Effect.gen(function* () {
      const team = yield* openTeam;
      const { agentIds, remove } = yield* open(team);
      const kept = yield* openAgentOnOwnTask(team.teammate, team.workspaceId);
      const all = [...agentIds, kept];

      for (const userId of [team.owner, team.teammate]) {
        const db = yield* memberDb(userId);

        yield* Effect.forEach(all, (agentId) => markAgentRead(db, agentId, LATER));
      }

      expect((yield* marksOn(all)).size).toBe(all.length * 2);
      yield* remove;

      const db = yield* Database;

      expect(
        yield* db.select({ id: agentTable.id }).from(agentTable).where(inArray(agentTable.id, all)),
      ).toEqual([{ id: kept }]);
      expect(yield* marksOn(all)).toEqual(
        new Map([
          [`${team.owner} ${kept}`, [LATER, false]],
          [`${team.teammate} ${kept}`, [LATER, false]],
        ]),
      );
    }),
  );
});

it.layer(getTestDB())("the agent_read backfill of read_state", (it) => {
  it.effect("copies each mark as it stands, leaves a newer one alone, and may run twice", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspaceId } = yield* openTeam;
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      const moved = yield* openAgentOnOwnTask(owner, workspaceId);
      const client = yield* SqlClient.SqlClient;

      yield* client`drop trigger agent_read_mirror on agent_read`;
      yield* client`insert into agent_read ${client.insert([
        { user_id: owner, agent_id: agentId, read_through: EARLIER, marked_unread: true },
        { user_id: teammate, agent_id: agentId, read_through: LATER, marked_unread: false },
        { user_id: owner, agent_id: moved, read_through: EARLIER, marked_unread: true },
      ])}`;
      yield* markAgentRead(yield* memberDb(owner), moved, LATER);

      const statements = yield* migrationStatements(MIGRATION);

      const run = client.withTransaction(
        Effect.forEach(statements, (statement) => client.unsafe(statement)),
      );

      const logged = yield* loggedMarks;
      yield* run;
      const once = yield* marksOn([agentId, moved]);
      expect(yield* loggedMarks).toEqual(logged);
      yield* run;

      expect(once).toEqual(
        new Map([
          [`${owner} ${agentId}`, [EARLIER, true]],
          [`${teammate} ${agentId}`, [LATER, false]],
          [`${owner} ${moved}`, [LATER, false]],
        ]),
      );
      expect(yield* marksOn([agentId, moved])).toEqual(once);
    }),
  );
});

it.layer(getTestDB())("the previous release's write to agent_read", (it) => {
  it.effect("is carried over and synced, and leaves alone what it did not change", () =>
    Effect.gen(function* () {
      const { owner, workspaceId } = yield* openTeam;
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      const reader = yield* memberDb(owner);
      const client = yield* SqlClient.SqlClient;
      const mark = Effect.map(marksOn([agentId]), (marks) => marks.get(`${owner} ${agentId}`));

      yield* client`insert into agent_read (user_id, agent_id, read_through) values (${owner}, ${agentId}, ${LATER})`;
      expect(yield* mark).toEqual([LATER, false]);
      expect(yield* loggedMarks).toHaveLength(1);

      yield* client`update agent_read set read_through = ${EARLIER}, marked_unread = true where agent_id = ${agentId}`;
      expect(yield* mark).toEqual([EARLIER, true]);
      expect(yield* loggedMarks).toHaveLength(2);

      yield* markAgentRead(reader, agentId, LATER);
      yield* client`update agent_read set read_through = ${BETWEEN} where agent_id = ${agentId}`;
      expect(yield* mark).toEqual([LATER, false]);

      yield* client`delete from agent where id = ${agentId}`;
      expect(yield* mark).toBeUndefined();
    }),
  );
});
