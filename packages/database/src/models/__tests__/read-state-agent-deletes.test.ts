import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { Database, type DatabaseServices } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import {
  deleteTask,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { deletePersonalAgents } from "../account-leaving.js";
import { deleteAgent, discardAgent } from "../agent-store.js";
import { markTargetDone, markTargetUnread, readReadStates } from "../read-state.js";
import { endVoiceCall, insertVoiceCall } from "../voice-calls.js";

const AT = new Date("2026-12-30T12:00:00Z");

const BLANK = { readThrough: null, markedUnread: false, doneThrough: null };
const MARKED = { readThrough: AT, markedUnread: true, doneThrough: AT };

const threadOf = (agentId: string) => ({
  kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
  agentId,
  threadId: randomUUID(),
});

interface Deletion {
  readonly open: (
    owner: string,
    workspaceId: string,
  ) => Effect.Effect<string, unknown, DatabaseServices>;
  readonly remove: (
    owner: string,
    agentId: string,
  ) => Effect.Effect<unknown, unknown, DatabaseServices>;
}

const openManager: Deletion["open"] = (owner, workspaceId) =>
  Effect.map(openManagerAgent(owner, workspaceId), ({ id }) => id);

const DELETIONS: readonly (readonly [string, Deletion])[] = [
  [
    "deleting the agent",
    {
      open: openManager,
      remove: (owner, agentId) =>
        Effect.flatMap(memberDb(owner), (db) =>
          deleteAgent(db, agentId, {
            standsStopped: () => Effect.succeed(true),
            beforeDelete: () => Effect.void,
          }),
        ),
    },
  ],
  ["discarding a start that failed", { open: openManager, remove: discardAgent }],
  [
    "deleting the agent's task",
    {
      open: openAgentOnOwnTask,
      remove: (owner, agentId) =>
        Effect.gen(function* () {
          const [agent] = yield* (yield* Database)
            .select({ taskId: agentTable.taskId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId));

          yield* deleteTask(owner, agent?.taskId ?? assert.fail("the agent is on no task"));
        }),
    },
  ],
  [
    "ending a call that said nothing",
    {
      open: openAgentOnOwnTask,
      remove: (owner, agentId) =>
        Effect.gen(function* () {
          yield* (yield* Database)
            .update(agentTable)
            .set({ descriptionSnapshot: null })
            .where(eq(agentTable.id, agentId));

          const now = yield* Clock.currentTimeMillis;

          const call = yield* insertVoiceCall(yield* memberDb(owner), {
            liveSessionId: `live-${randomUUID()}`,
            agentId,
            voice: "marin",
            startedAt: new Date(now),
            leaseUntil: new Date(now + 60_000),
          });

          yield* endVoiceCall(owner, call.id);
        }),
    },
  ],
  [
    "deleting the account it serves",
    {
      open: (owner, workspaceId) =>
        Effect.map(openChiefOfStaff(owner, workspaceId), ({ id }) => id),
      remove: (owner) => Effect.flatMap(memberDb(owner), deletePersonalAgents),
    },
  ],
];

it.layer(getTestDB())("the thread marks of a deleted agent", (it) => {
  it.effect.each(DELETIONS)("%s takes every reader's, and no other agent's", ([, deletion]) =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const readers = [yield* memberDb(owner), yield* memberDb(yield* openAccount)];
      const bystander = yield* openAccount;
      const agentId = yield* deletion.open(owner, workspaceId);
      const kept = yield* deletion.open(bystander, yield* openWorkspace(bystander));
      const threads = [threadOf(agentId), threadOf(agentId), threadOf(kept)];

      for (const reader of readers) {
        for (const thread of threads) {
          yield* markTargetUnread(reader, thread, AT);
          yield* markTargetDone(reader, thread, AT);
        }
      }

      yield* deletion.remove(owner, agentId);

      const left = yield* (yield* Database)
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.id, agentId));

      assert.deepEqual(left, []);

      for (const reader of readers) {
        assert.deepEqual(yield* readReadStates(reader, threads), [BLANK, BLANK, MARKED]);
      }
    }),
  );
});
