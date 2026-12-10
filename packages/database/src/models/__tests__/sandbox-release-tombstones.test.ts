import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { task } from "../../schemas/task.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  forgetAgentStartSnapshot,
  recordSessionSnapshot,
  settledSessionSandbox,
} from "../agent-session-sandboxes.js";
import { dueSandboxReleaseTombstones } from "../sandbox-release-tombstones.js";

const FIXTURE_PROVIDER = SANDBOX_PROVIDER.INSTABOX;

const PREVIEW_NAMESPACE = "pv000000-";

const RECORDED_AT = new Date("2026-12-09T12:00:00Z");

const DUE_BY = new Date("2100-01-01T00:00:00Z");

const LIMIT = 50;

const openSavedAgent = (namespace: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    const sessionId = `wrun_${randomUUID()}`;
    const instanceId = `${namespace}box_${randomUUID()}`;
    const savedAs = `snap_saved_${randomUUID()}`;
    const startedFrom = `snap_start_${randomUUID()}`;
    const home = { provider: FIXTURE_PROVIDER, namespace };

    yield* settledSessionSandbox(
      { sessionId, agentId, recordedAt: RECORDED_AT },
      home,
      Effect.succeed({ ...home, instanceId }),
    );
    yield* recordSessionSnapshot(sessionId, instanceId, {
      id: savedAs,
      at: RECORDED_AT,
      expiresAt: undefined,
    });
    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          sandboxProvider: FIXTURE_PROVIDER,
          startedFrom: {
            agentId: randomUUID(),
            steps: 1,
            totalSteps: 1,
            snapshot: startedFrom,
            snapshotNamespace: namespace,
            snapshotProvider: FIXTURE_PROVIDER,
          },
        })
        .where(eq(agentTable.id, agentId)),
    );

    const [row] = yield* Database.use((db) =>
      db.select({ taskId: agentTable.taskId }).from(agentTable).where(eq(agentTable.id, agentId)),
    );

    assert.ok(row?.taskId);

    return { agentId, sessionId, taskId: row.taskId, instanceId, savedAs, startedFrom };
  });

const taskDeleted = (taskId: string) =>
  Database.use((db) => db.delete(task).where(eq(task.id, taskId)));

const dueOf = (namespace: string) =>
  dueSandboxReleaseTombstones({ namespace, providers: [FIXTURE_PROVIDER] }, DUE_BY, LIMIT);

it.layer(getTestDB())("a deleted agent's sandbox release", (it) => {
  it.effect(
    "a task's delete leaves its agent's sandbox, saved snapshot and start snapshot to release",
    () =>
      Effect.gen(function* () {
        const saved = yield* openSavedAgent("");
        yield* taskDeleted(saved.taskId);

        const due = (yield* dueOf(""))
          .filter(
            (each) => each.snapshotId === saved.savedAs || each.snapshotId === saved.startedFrom,
          )
          .map(({ provider, instanceId, snapshotId }) => ({ provider, instanceId, snapshotId }));

        assert.deepEqual(
          due.toSorted(
            (one, other) => Number(one.instanceId === null) - Number(other.instanceId === null),
          ),
          [
            { provider: FIXTURE_PROVIDER, instanceId: saved.instanceId, snapshotId: saved.savedAs },
            { provider: FIXTURE_PROVIDER, instanceId: null, snapshotId: saved.startedFrom },
          ],
        );
      }),
  );

  it.effect("an unplaced fork's start snapshot is left to release on its source's provider", () =>
    Effect.gen(function* () {
      const source = yield* openSavedAgent("");
      const userId = yield* openAccount;
      const forkId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const startedFrom = `snap_start_${randomUUID()}`;

      const [fork] = yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({
            sandboxProvider: null,
            startedFrom: {
              agentId: source.agentId,
              steps: 1,
              totalSteps: 1,
              snapshot: startedFrom,
              snapshotNamespace: "",
            },
          })
          .where(eq(agentTable.id, forkId))
          .returning({ taskId: agentTable.taskId }),
      );

      assert.ok(fork?.taskId);
      yield* taskDeleted(fork.taskId);

      assert.deepEqual(
        (yield* dueOf(""))
          .filter((each) => each.snapshotId === startedFrom)
          .map(({ provider }) => provider),
        [FIXTURE_PROVIDER],
      );
    }),
  );

  it.effect("a deployment never reads another namespace's releases", () =>
    Effect.gen(function* () {
      const preview = yield* openSavedAgent(PREVIEW_NAMESPACE);
      yield* taskDeleted(preview.taskId);

      const production = yield* dueOf("");

      assert.equal(
        production.some((each) => each.instanceId === preview.instanceId),
        false,
      );
      assert.equal(
        (yield* dueOf(PREVIEW_NAMESPACE)).some((each) => each.instanceId === preview.instanceId),
        true,
      );
    }),
  );

  it.effect("a replaced saved snapshot and a cleared start snapshot are left to release", () =>
    Effect.gen(function* () {
      const saved = yield* openSavedAgent("");
      const savedAgain = `snap_saved_${randomUUID()}`;
      yield* recordSessionSnapshot(saved.sessionId, saved.instanceId, {
        id: savedAgain,
        at: RECORDED_AT,
        expiresAt: undefined,
      });
      yield* forgetAgentStartSnapshot(saved.agentId, saved.startedFrom);

      const due = (yield* dueOf(""))
        .filter(
          (each) =>
            each.instanceId === saved.instanceId ||
            each.snapshotId === saved.savedAs ||
            each.snapshotId === saved.startedFrom ||
            each.snapshotId === savedAgain,
        )
        .map(({ instanceId, snapshotId }) => ({ instanceId, snapshotId }));

      assert.deepEqual(
        due.toSorted((one, other) => (one.snapshotId ?? "").localeCompare(other.snapshotId ?? "")),
        [
          { instanceId: null, snapshotId: saved.savedAs },
          { instanceId: null, snapshotId: saved.startedFrom },
        ],
      );
    }),
  );
});
