import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentSandboxRelease, recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import {
  recordSessionSnapshot,
  settledSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { task } from "@repo/database/schemas/task";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_CALL, MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";
import {
  releaseDeletedSandboxes,
  releaseUnusedSandboxes,
  SessionSandboxes,
  sessionSandboxesLayer,
} from "./session-sandboxes.js";

const NAME = "unused-sandbox";

const USED_AT = new Date("2026-12-01T12:00:00Z");

const RECORDED_AT = new Date("2026-12-09T12:00:00Z");

const DELETED_AT = new Date("2100-01-01T00:00:00Z").getTime();

const HOME = { provider: MEMORY_PROVIDER, namespace: "" };

const openAgent = (startedFrom?: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          sandboxProvider: MEMORY_PROVIDER,
          startedFrom:
            startedFrom === undefined
              ? null
              : {
                  agentId: randomUUID(),
                  steps: 1,
                  totalSteps: 1,
                  snapshot: startedFrom,
                  snapshotNamespace: "",
                },
        })
        .where(eq(agentTable.id, agentId)),
    );

    return agentId;
  });

const savedOn = (agentId: string, instanceId: string, savedAs: string) =>
  Effect.gen(function* () {
    const sessionId = `wrun_${randomUUID()}`;
    yield* settledSessionSandbox(
      { sessionId, agentId, recordedAt: RECORDED_AT },
      HOME,
      Effect.succeed({ ...HOME, instanceId }),
    );
    yield* recordSessionSnapshot(sessionId, instanceId, savedAs, RECORDED_AT);
  });

const agentDeleted = (agentId: string) =>
  Effect.gen(function* () {
    const [row] = yield* Database.use((db) =>
      db.select({ taskId: agentTable.taskId }).from(agentTable).where(eq(agentTable.id, agentId)),
    );

    assert.ok(row?.taskId);
    const taskId = row.taskId;
    yield* Database.use((db) => db.delete(task).where(eq(task.id, taskId)));
  });

const released = (sandboxes: ReturnType<typeof memorySandbox>, now: number) =>
  releaseDeletedSandboxes(now).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

it.layer(getTestDB())("an unused sandbox's release", (it) => {
  it.effect(
    "on a provider that pauses but keeps no snapshots pauses the sandbox and never deletes it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sandboxes = memorySandbox({ keepsNoSnapshots: true, pauses: true });
        sandboxes.stand({ name: NAME });
        yield* recordAgentSandboxOpen(agentId, {
          at: USED_AT,
          writtenBefore: USED_AT,
          sandboxName: NAME,
        });

        const now = USED_AT.getTime() + Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR) + 1;
        yield* TestClock.setTime(now);

        yield* releaseUnusedSandboxes(now).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        );

        assert.deepEqual(
          {
            deleted: sandboxes.state.deleted,
            status: sandboxes.state.sandboxes.get(NAME)?.status,
            release: Option.getOrThrow(yield* agentSandboxRelease(NAME)).state,
          },
          {
            deleted: [],
            status: SANDBOX_STATUS.STOPPED,
            release: AGENT_SANDBOX_STATE.RELEASED,
          },
        );
      }),
  );
});

it.effect(
  "a deleted workspace's sandbox its provider refuses to delete fails, and its saved snapshot is still deleted",
  () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({
        refuse: (call) =>
          call === MEMORY_CALL.DESTROY ? { status: 500, message: "try later" } : undefined,
      });

      sandboxes.stand({ name: NAME });
      const savedAs = yield* sandboxes.service.snapshot(NAME);

      const failure = yield* Effect.flip(
        SessionSandboxes.use((each) =>
          each.deleteFor({
            sessionId: "wrun_fixture",
            provider: SANDBOX_PROVIDER.VERCEL,
            instanceId: NAME,
            savedAs,
          }),
        ).pipe(
          Effect.provide(sessionSandboxesLayer),
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        ),
      );

      assert.equal(failure._tag, "SandboxUnavailable");
      assert.deepEqual([...sandboxes.state.goneSnapshots], [savedAs]);
    }),
);

it.layer(getTestDB())("a deleted agent's sandbox release", (it) => {
  it.effect(
    "deletes the box, its saved snapshot and the snapshot it started from on its provider",
    () =>
      Effect.gen(function* () {
        const sandboxes = memorySandbox();
        const box = `box_${randomUUID()}`;
        const savedAs = `snap_saved_${randomUUID()}`;
        const startedFrom = `snap_start_${randomUUID()}`;
        sandboxes.stand({ name: box });
        const agentId = yield* openAgent(startedFrom);
        yield* savedOn(agentId, box, savedAs);
        yield* agentDeleted(agentId);

        yield* released(sandboxes, DELETED_AT);

        assert.deepEqual(
          {
            standing: sandboxes.state.sandboxes.has(box),
            saved: sandboxes.state.goneSnapshots.has(savedAs),
            started: sandboxes.state.goneSnapshots.has(startedFrom),
          },
          { standing: false, saved: true, started: true },
        );
      }),
  );

  it.effect("keeps a snapshot a waiting fork still starts from", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const box = `box_${randomUUID()}`;
      const savedAs = `snap_saved_${randomUUID()}`;
      const source = yield* openAgent();
      yield* savedOn(source, box, savedAs);
      yield* openAgent(savedAs);
      yield* agentDeleted(source);

      yield* released(sandboxes, DELETED_AT);

      assert.equal(sandboxes.state.goneSnapshots.has(savedAs), false);
    }),
  );

  it.effect("comes again for a box its provider refused to delete", () =>
    Effect.gen(function* () {
      const box = `box_${randomUUID()}`;
      const refusing = { on: true };

      const sandboxes = memorySandbox({
        refuse: (call, name) =>
          refusing.on && call === MEMORY_CALL.DESTROY && name === box
            ? { status: 500, message: "the provider is down" }
            : undefined,
      });

      sandboxes.stand({ name: box });
      const agentId = yield* openAgent();
      yield* savedOn(agentId, box, `snap_saved_${randomUUID()}`);
      yield* agentDeleted(agentId);

      yield* released(sandboxes, DELETED_AT);
      refusing.on = false;
      yield* released(sandboxes, DELETED_AT);
      const standingBeforeRetry = sandboxes.state.sandboxes.has(box);
      yield* released(sandboxes, DELETED_AT + Duration.toMillis(SANDBOX_RELEASE.DELETED_RETRY));

      assert.deepEqual(
        { standingBeforeRetry, standing: sandboxes.state.sandboxes.has(box) },
        { standingBeforeRetry: true, standing: false },
      );
    }),
  );
});
