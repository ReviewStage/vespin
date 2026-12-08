import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { BASE_SNAPSHOT_STATE } from "@repo/database/base-snapshot-vocabulary";
import { Database } from "@repo/database/core/query";
import { baseSnapshotTable } from "@repo/database/schemas";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { namespacedSandbox, Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SNAPSHOT_PURGE_REFUSAL, snapshotPurged } from "./sandbox-path-purge.js";

const PREVIEW = "pv0a1b2c-";

const AT = new Date("2026-12-08T19:00:00Z");

const previewIn = (namespace: string) => {
  const memory = memorySandbox();

  const sandbox = namespacedSandbox(memory.service, {
    namespace,
    holds: (id) => id.startsWith(namespace),
  });

  const listed = Effect.sync(() =>
    memory.state.snapshots
      .map((each) => each.id)
      .filter((id) => !memory.state.goneSnapshots.has(id)),
  );

  return { memory, sandbox, listed };
};

const sessionSaved = (namespace: string, provider: string, snapshotId: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    const agentId = yield* openAgentOnOwnTask(userId, workspaceId);
    const sessionId = `wrun_${randomUUID()}`;

    yield* Effect.flatMap(Database, (db) =>
      db.insert(agentSessionSandboxTable).values({
        sessionId,
        agentId,
        provider,
        namespace,
        instanceId: `agent-sandbox-${randomUUID()}`,
        snapshotId,
        snapshotAt: AT,
        recordedAt: AT,
      }),
    );

    return { sessionId, workspaceId };
  });

const sessionRow = (sessionId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ snapshotId: agentSessionSandboxTable.snapshotId })
      .from(agentSessionSandboxTable)
      .where(eq(agentSessionSandboxTable.sessionId, sessionId)),
  );

it.layer(getTestDB())("a sandbox path check's snapshot purge", (it) => {
  it.effect(
    "deletes a snapshot this Preview's session row names, confirms it gone, and forgets the row",
    () =>
      Effect.gen(function* () {
        const { memory, sandbox, listed } = previewIn(PREVIEW);
        const snapshotId = `snap_${randomUUID()}`;
        memory.state.snapshots.push({ id: snapshotId, name: "agent-sandbox-x", running: "1" });
        const { sessionId } = yield* sessionSaved(PREVIEW, sandbox.provider, snapshotId);

        const purged = yield* snapshotPurged(snapshotId, false, listed).pipe(
          Effect.provideService(Sandbox, sandbox),
        );

        assert.ok("purged" in purged);
        assert.equal(purged.afterListed, false);
        assert.deepEqual(
          purged.matched.sessions.map((row) => row.sessionId),
          [sessionId],
        );
        assert.ok(memory.state.goneSnapshots.has(snapshotId));
        assert.deepEqual(yield* sessionRow(sessionId), []);
      }),
  );

  it.effect("keeps the session row of a snapshot the provider still lists after its delete", () =>
    Effect.gen(function* () {
      const { memory, sandbox } = previewIn(PREVIEW);
      const snapshotId = `snap_${randomUUID()}`;
      memory.state.snapshots.push({ id: snapshotId, name: "agent-sandbox-x", running: "1" });
      const { sessionId } = yield* sessionSaved(PREVIEW, sandbox.provider, snapshotId);

      const purged = yield* snapshotPurged(snapshotId, false, Effect.succeed([snapshotId])).pipe(
        Effect.provideService(Sandbox, sandbox),
      );

      assert.ok("unconfirmed" in purged);
      assert.deepEqual(yield* sessionRow(sessionId), [{ snapshotId }]);
    }),
  );

  it.effect.each([
    {
      name: "outside a Preview's namespace",
      namespace: "preview-1-",
      rowNamespace: "preview-1-",
      rowProvider: undefined,
      base: false,
      running: false,
      refused: SNAPSHOT_PURGE_REFUSAL.NOT_PREVIEW,
    },
    {
      name: "that a base snapshot row of another namespace names",
      namespace: PREVIEW,
      rowNamespace: PREVIEW,
      rowProvider: undefined,
      base: true,
      running: false,
      refused: SNAPSHOT_PURGE_REFUSAL.BASE,
    },
    {
      name: "that only another namespace's session row names",
      namespace: PREVIEW,
      rowNamespace: "",
      rowProvider: undefined,
      base: false,
      running: false,
      refused: SNAPSHOT_PURGE_REFUSAL.UNRECORDED,
    },
    {
      name: "that only another provider's session row names",
      namespace: PREVIEW,
      rowNamespace: PREVIEW,
      rowProvider: "elsewhere",
      base: false,
      running: false,
      refused: SNAPSHOT_PURGE_REFUSAL.UNRECORDED,
    },
    {
      name: "while a run is going",
      namespace: PREVIEW,
      rowNamespace: PREVIEW,
      rowProvider: undefined,
      base: false,
      running: true,
      refused: SNAPSHOT_PURGE_REFUSAL.RUNNING,
    },
  ])("refuses a snapshot $name and leaves it and its row", (row) =>
    Effect.gen(function* () {
      const { memory, sandbox, listed } = previewIn(row.namespace);
      const snapshotId = `snap_${randomUUID()}`;
      memory.state.snapshots.push({ id: snapshotId, name: "agent-sandbox-x", running: "1" });

      const { sessionId } = yield* sessionSaved(
        row.rowNamespace,
        row.rowProvider ?? sandbox.provider,
        snapshotId,
      );

      if (row.base) {
        yield* Effect.flatMap(Database, (db) =>
          db.insert(baseSnapshotTable).values({
            provider: sandbox.provider,
            namespace: "",
            provisionHash: randomUUID(),
            vcpus: 2,
            state: BASE_SNAPSHOT_STATE.READY,
            snapshotId,
            buildStartedAt: AT,
            readyAt: AT,
          }),
        );
      }

      const purged = yield* snapshotPurged(snapshotId, row.running, listed).pipe(
        Effect.provideService(Sandbox, sandbox),
      );

      assert.ok("refused" in purged);
      assert.equal(purged.refused, row.refused);
      assert.equal(memory.state.goneSnapshots.has(snapshotId), false);
      assert.deepEqual(yield* sessionRow(sessionId), [{ snapshotId }]);
    }),
  );
});
