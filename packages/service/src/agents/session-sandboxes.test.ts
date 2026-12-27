import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import {
  agentSandboxRelease,
  markAgentSandboxReleasing,
  recordAgentSandboxDeleted,
  recordAgentSandboxOpen,
} from "@repo/database/models/agent-sandboxes";
import {
  recordSessionSnapshot,
  sessionSandboxOf,
  settledSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { dueSandboxReleaseTombstones } from "@repo/database/models/sandbox-release-tombstones";
import { withSessionClaim } from "@repo/database/models/session-claims";
import {
  conversations,
  organization,
  sandboxReleaseTombstoneTable,
  sessionClaimTable,
} from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { task } from "@repo/database/schemas/task";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import {
  PUT_AWAY,
  SANDBOX_STATUS,
  SandboxLeftBehind,
  SandboxRegistry,
  SandboxUnavailable,
} from "@repo/sandbox";
import { MEMORY_CALL, MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Deferred, Duration, Effect, Fiber, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import { beforeWorkspaceDeletion } from "../accounts/workspace-deletion.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import {
  agentSandboxOf,
  openAgentSandbox,
  putAwaySandbox,
  reopenedOf,
} from "./agent-sandbox-open.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { ownDriveOf } from "./drive-era.js";
import { leftBehindRecorded } from "./sandbox-left-behind.js";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";
import { recordedSandboxUse } from "./sandbox-use.js";
import {
  deletedWithWorkspace,
  releaseDeletedSandboxes,
  releaseUnusedSandboxes,
  sessionSandboxesLayer,
} from "./session-sandboxes.js";

const USED_AT = new Date("2026-12-01T12:00:00Z");

const RECORDED_AT = new Date("2026-12-09T12:00:00Z");

const DELETED_AT = new Date("2100-01-01T00:00:00Z").getTime();

const CLAIM_HELD_UNTIL = new Date("2100-01-01T01:00:00Z");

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
                  snapshotProvider: MEMORY_PROVIDER,
                },
        })
        .where(eq(agentTable.id, agentId)),
    );

    return agentId;
  });

const recordedOn = (agentId: string, instanceId: string) =>
  Effect.gen(function* () {
    const sessionId = `wrun_${randomUUID()}`;
    yield* settledSessionSandbox(
      { sessionId, agentId, recordedAt: RECORDED_AT },
      HOME,
      Effect.succeed({ ...HOME, instanceId }),
    );

    return sessionId;
  });

const savedOn = (agentId: string, instanceId: string, savedAs: string) =>
  Effect.gen(function* () {
    const sessionId = yield* recordedOn(agentId, instanceId);
    yield* recordSessionSnapshot(sessionId, instanceId, {
      id: savedAs,
      at: RECORDED_AT,
      expiresAt: undefined,
    });

    return sessionId;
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

const workspaceRunning = (agentId: string, sessionId: string) =>
  Effect.gen(function* () {
    const [row] = yield* Database.use((db) =>
      db
        .select({
          organizationId: agentTable.organizationId,
          conversationId: agentTable.conversationId,
        })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    assert.ok(row);
    yield* Database.use((db) =>
      db
        .update(conversations)
        .set({ runtimeSessionId: sessionId })
        .where(eq(conversations.id, row.conversationId)),
    );

    return row.organizationId;
  });

const sessionHeldElsewhere = (sessionId: string) =>
  Database.use((db) =>
    db
      .insert(sessionClaimTable)
      .values({ sessionId, holder: randomUUID(), heldUntil: CLAIM_HELD_UNTIL }),
  );

const released = (sandboxes: ReturnType<typeof memorySandbox>, now: number) =>
  releaseDeletedSandboxes(now).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

const unusedSince = (agentId: string, sandboxName: string) =>
  recordAgentSandboxOpen(agentId, { at: USED_AT, writtenBefore: USED_AT, sandboxName });

const unusedSaved = (sandboxes: ReturnType<typeof memorySandbox>, name: string, savedAs: string) =>
  Effect.gen(function* () {
    sandboxes.stand({ name });
    const agentId = yield* openAgent();
    const sessionId = yield* savedOn(agentId, name, savedAs);
    yield* unusedSince(agentId, name);

    return sessionId;
  });

const savedAndDeleted = (sandboxes: ReturnType<typeof memorySandbox>, sessionId: string) =>
  Effect.gen(function* () {
    const { instanceId } = Option.getOrThrow(yield* sessionSandboxOf(sessionId));
    const savedAs = `snap_saved_${randomUUID()}`;
    yield* recordSessionSnapshot(sessionId, instanceId, {
      id: savedAs,
      at: RECORDED_AT,
      expiresAt: undefined,
    });
    yield* sandboxes.service.delete(instanceId);
    yield* recordAgentSandboxDeleted(HOME, instanceId, RECORDED_AT);

    return savedAs;
  });

const wokenOn = (sandboxes: ReturnType<typeof memorySandbox>, sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* agentSandboxOf(sandboxes.service, sessionId);
    assert.ok(standing !== undefined);
    yield* openAgentSandbox(yield* reopenedOf(sessionId, standing));
  }).pipe(
    Effect.provideService(SandboxRegistry, sandboxes.registry),
    Effect.provideService(AgentImage, fixtureAgentImage()),
  );

const releasedAt = USED_AT.getTime() + Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR) + 1;

const releasedUnused = (sandboxes: ReturnType<typeof memorySandbox>) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(releasedAt);

    yield* releaseUnusedSandboxes(releasedAt).pipe(
      Effect.provideService(SandboxRegistry, sandboxes.registry),
    );
  });

const providerOf = (agentId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ provider: agentTable.sandboxProvider })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    ),
    ([row]) => row?.provider,
  );

it.layer(getTestDB())("an unused sandbox's release", (it) => {
  it.effect.each([
    { left: "nothing else", savedElsewhere: false, startedFrom: undefined, provider: null },
    {
      left: "another session's saved snapshot",
      savedElsewhere: true,
      startedFrom: undefined,
      provider: MEMORY_PROVIDER,
    },
    {
      left: "the snapshot it was forked from",
      savedElsewhere: false,
      startedFrom: "snap_start",
      provider: MEMORY_PROVIDER,
    },
  ])("of an agent's last session sandbox, with $left left, leaves its provider $provider", (row) =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const name = `box_${randomUUID()}`;
      sandboxes.stand({ name });

      const agentId = yield* openAgent(
        row.startedFrom === undefined ? undefined : `${row.startedFrom}_${randomUUID()}`,
      );

      yield* savedOn(agentId, name, `snap_saved_${randomUUID()}`);

      if (row.savedElsewhere) {
        yield* savedOn(agentId, `box_${randomUUID()}`, `snap_saved_${randomUUID()}`);
      }

      yield* unusedSince(agentId, name);

      yield* releasedUnused(sandboxes);

      assert.equal(yield* providerOf(agentId), row.provider);
    }),
  );

  it.effect("of an archived agent destroys its paused sandbox an hour after the archive", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({ pauses: true });
      const name = `box_${randomUUID()}`;
      const { running } = sandboxes.stand({ name });
      const agentId = yield* openAgent();
      const session = yield* recordedOn(agentId, name);
      yield* unusedSince(agentId, name);

      yield* putAwaySandbox(sandboxes.service, { name, running, session }).pipe(
        Effect.provideService(SandboxRegistry, sandboxes.registry),
      );
      const paused = sandboxes.state.sandboxes.get(name)?.status;
      yield* Database.use((db) =>
        db.update(agentTable).set({ archivedAt: USED_AT }).where(eq(agentTable.id, agentId)),
      );

      const archivedFor = (since: Duration.Duration) =>
        Effect.gen(function* () {
          const now = USED_AT.getTime() + Duration.toMillis(since);
          yield* TestClock.setTime(now);
          yield* releaseUnusedSandboxes(now).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
          );

          return sandboxes.state.sandboxes.has(name);
        });

      const standingBefore = yield* archivedFor(Duration.minutes(59));
      const standingAfter = yield* archivedFor(Duration.minutes(61));

      assert.deepEqual(
        {
          paused,
          standingBefore,
          standingAfter,
          recorded: Option.isSome(yield* sessionSandboxOf(session)),
        },
        {
          paused: SANDBOX_STATUS.STOPPED,
          standingBefore: true,
          standingAfter: false,
          recorded: false,
        },
      );
    }),
  );

  it.effect("on a provider that puts away by pause deletes the sandbox and its snapshot", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({ pauses: true }, { putAway: PUT_AWAY.PAUSE });
      const name = `box_${randomUUID()}`;
      const savedAs = `snap_saved_${randomUUID()}`;
      const sessionId = yield* unusedSaved(sandboxes, name, savedAs);

      yield* releasedUnused(sandboxes);

      assert.deepEqual(
        {
          standing: sandboxes.state.sandboxes.has(name),
          saved: sandboxes.state.goneSnapshots.has(savedAs),
          recorded: Option.isSome(yield* sessionSandboxOf(sessionId)),
          release: Option.getOrThrow(yield* agentSandboxRelease(name)).state,
        },
        { standing: false, saved: true, recorded: false, release: AGENT_SANDBOX_STATE.RELEASED },
      );
    }),
  );

  it.effect(
    "keeps a saved agent whose sandbox is deleted for 30 days, even one marked before",
    () =>
      Effect.gen(function* () {
        const sandboxes = memorySandbox({ pauses: true }, { putAway: PUT_AWAY.PAUSE });
        const name = `box_${randomUUID()}`;
        const marked = `box_${randomUUID()}`;

        const saved = yield* Effect.forEach([name, marked], (sandboxName) =>
          Effect.gen(function* () {
            sandboxes.stand({ name: sandboxName });
            const agentId = yield* openAgent();
            const sessionId = yield* recordedOn(agentId, sandboxName);
            yield* unusedSince(agentId, sandboxName);
            const savedAs = yield* savedAndDeleted(sandboxes, sessionId);

            return { sandboxName, sessionId, savedAs };
          }),
        );

        const wasMarked = yield* markAgentSandboxReleasing(marked, {
          usedBy: USED_AT,
          savedUsedBy: USED_AT,
          archivedBy: USED_AT,
        });

        const sweptAfter = (since: Duration.Duration) =>
          Effect.gen(function* () {
            const now = USED_AT.getTime() + Duration.toMillis(since);
            yield* TestClock.setTime(now);
            yield* releaseUnusedSandboxes(now).pipe(
              Effect.provideService(SandboxRegistry, sandboxes.registry),
            );

            return yield* Effect.forEach(saved, ({ sandboxName, sessionId, savedAs }) =>
              Effect.gen(function* () {
                return {
                  snapshotDeleted: sandboxes.state.goneSnapshots.has(savedAs),
                  recorded: Option.isSome(yield* sessionSandboxOf(sessionId)),
                  release: Option.getOrThrow(yield* agentSandboxRelease(sandboxName)).state,
                };
              }),
            );
          });

        const kept = { snapshotDeleted: false, recorded: true, release: AGENT_SANDBOX_STATE.LIVE };

        const gone = {
          snapshotDeleted: true,
          recorded: false,
          release: AGENT_SANDBOX_STATE.RELEASED,
        };

        assert.equal(wasMarked, true);
        assert.deepEqual(yield* sweptAfter(Duration.days(8)), [kept, kept]);
        assert.deepEqual(yield* sweptAfter(Duration.days(31)), [gone, gone]);
      }),
  );

  it.effect("deletes an archived agent's saved snapshot an hour after the archive", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({ pauses: true }, { putAway: PUT_AWAY.PAUSE });
      const name = `box_${randomUUID()}`;
      sandboxes.stand({ name });
      const agentId = yield* openAgent();
      const sessionId = yield* recordedOn(agentId, name);
      yield* unusedSince(agentId, name);
      const savedAs = yield* savedAndDeleted(sandboxes, sessionId);
      yield* Database.use((db) =>
        db.update(agentTable).set({ archivedAt: USED_AT }).where(eq(agentTable.id, agentId)),
      );

      const deletedAfter = (since: Duration.Duration) =>
        Effect.gen(function* () {
          const now = USED_AT.getTime() + Duration.toMillis(since);
          yield* TestClock.setTime(now);
          yield* releaseUnusedSandboxes(now).pipe(
            Effect.provideService(SandboxRegistry, sandboxes.registry),
          );

          return sandboxes.state.goneSnapshots.has(savedAs);
        });

      assert.equal(yield* deletedAfter(Duration.minutes(59)), false);
      assert.equal(yield* deletedAfter(Duration.minutes(61)), true);
    }),
  );

  it.effect("keeps a paused sandbox a wake resumed after the release first read it", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({ pauses: true }, { putAway: PUT_AWAY.PAUSE });
      const name = `box_${randomUUID()}`;
      sandboxes.stand({ name, status: SANDBOX_STATUS.STOPPED });
      const agentId = yield* openAgent();
      const sessionId = yield* recordedOn(agentId, name);
      yield* unusedSince(agentId, name);
      const context = yield* Effect.context<DatabaseServices>();
      const open = sandboxes.registry.open;
      const woken = { once: false };

      vi.spyOn(sandboxes.registry, "open").mockImplementation((placement) => {
        if (woken.once) return open(placement);
        woken.once = true;

        return Effect.andThen(
          Effect.provideContext(Effect.orDie(wokenOn(sandboxes, sessionId)), context),
          open(placement),
        );
      });

      yield* releasedUnused(sandboxes);
      vi.restoreAllMocks();

      assert.deepEqual(
        {
          status: sandboxes.state.sandboxes.get(name)?.status,
          release: Option.getOrThrow(yield* agentSandboxRelease(name)).state,
        },
        { status: SANDBOX_STATUS.RUNNING, release: AGENT_SANDBOX_STATE.LIVE },
      );
    }),
  );

  it.effect("leaves a paused sandbox to a wake that holds its session's claim", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({ pauses: true }, { putAway: PUT_AWAY.PAUSE });
      const name = `box_${randomUUID()}`;
      sandboxes.stand({ name, status: SANDBOX_STATUS.STOPPED });
      const agentId = yield* openAgent();
      const sessionId = yield* recordedOn(agentId, name);
      yield* unusedSince(agentId, name);
      yield* TestClock.setTime(releasedAt);
      const held = yield* Deferred.make<void>();
      const go = yield* Deferred.make<void>();

      const waking = yield* Effect.forkChild(
        withSessionClaim(
          sessionId,
          Effect.gen(function* () {
            yield* Deferred.succeed(held, undefined);
            yield* Deferred.await(go);
            yield* recordedSandboxUse(name);
            yield* sandboxes.service.resume(name);
          }),
        ),
      );

      yield* Deferred.await(held);
      yield* releasedUnused(sandboxes);
      const standingAfterRelease = sandboxes.state.sandboxes.has(name);
      yield* Deferred.succeed(go, undefined);
      yield* Fiber.join(waking);

      assert.deepEqual(
        {
          standingAfterRelease,
          status: sandboxes.state.sandboxes.get(name)?.status,
          release: Option.getOrThrow(yield* agentSandboxRelease(name)).state,
        },
        {
          standingAfterRelease: true,
          status: SANDBOX_STATUS.RUNNING,
          release: AGENT_SANDBOX_STATE.RELEASING,
        },
      );
    }),
  );

  it.effect("keeps a snapshot a waiting fork still starts from", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const name = `box_${randomUUID()}`;
      const savedAs = `snap_saved_${randomUUID()}`;
      yield* unusedSaved(sandboxes, name, savedAs);
      yield* openAgent(savedAs);

      yield* releasedUnused(sandboxes);

      assert.deepEqual(
        {
          standing: sandboxes.state.sandboxes.has(name),
          saved: sandboxes.state.goneSnapshots.has(savedAs),
        },
        { standing: false, saved: false },
      );
    }),
  );

  it.effect(
    "on a provider that keeps snapshots deletes the sandbox but keeps its own drive, which may still hold work never moved onto a disk",
    () =>
      Effect.gen(function* () {
        const sandboxes = memorySandbox();
        const name = `box_${randomUUID()}`;
        sandboxes.stand({ name });
        sandboxes.state.volumes.add(ownDriveOf(name));
        const agentId = yield* openAgent();
        yield* savedOn(agentId, name, `snap_saved_${randomUUID()}`);
        yield* unusedSince(agentId, name);

        yield* releasedUnused(sandboxes);

        assert.deepEqual(
          { deleted: sandboxes.state.deleted, drives: [...sandboxes.state.volumes] },
          { deleted: [name], drives: [ownDriveOf(name)] },
        );
      }),
  );
});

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

  it.effect("deletes a box a failed create left behind, and acts on no snapshot", () =>
    Effect.gen(function* () {
      const box = `box_${randomUUID()}`;
      const refusing = { on: true };

      const sandboxes = memorySandbox({
        refuse: (call) =>
          call === MEMORY_CALL.INFO || (refusing.on && call === MEMORY_CALL.DESTROY)
            ? { status: 503, message: "service unavailable" }
            : undefined,
      });

      yield* Effect.flip(
        leftBehindRecorded(sandboxes.service)(
          sandboxes.service.create({ label: box, from: { blank: true }, tags: {}, env: {} }),
        ),
      );
      const standingAfterCreate = sandboxes.state.sandboxes.has(box);
      refusing.on = false;

      yield* released(sandboxes, DELETED_AT);

      const pending = yield* dueSandboxReleaseTombstones(
        { namespace: HOME.namespace, providers: [HOME.provider] },
        new Date(DELETED_AT),
        SANDBOX_RELEASE.SWEEP_LIMIT,
      );

      expect({
        standingAfterCreate,
        standing: sandboxes.state.sandboxes.has(box),
        tombstoned: pending.some((each) => each.instanceId === box),
        snapshotsDeleted: sandboxes.state.goneSnapshots.size,
      }).toEqual({
        standingAfterCreate: true,
        standing: false,
        tombstoned: false,
        snapshotsDeleted: 0,
      });
    }),
  );

  it.effect("records a box a failed create left behind even when its caller is interrupted", () =>
    Effect.gen(function* () {
      const box = `box_${randomUUID()}`;
      const sandboxes = memorySandbox();
      const failing = yield* Deferred.make<void>();
      const fails = yield* Deferred.make<void>();

      const left = new SandboxLeftBehind({
        provider: MEMORY_PROVIDER,
        instanceId: box,
        cause: new SandboxUnavailable({ detail: "service unavailable" }),
      });

      const creating = yield* Effect.forkChild(
        leftBehindRecorded(sandboxes.service)(
          Effect.uninterruptible(
            Deferred.succeed(failing, undefined).pipe(
              Effect.andThen(Deferred.await(fails)),
              Effect.andThen(Effect.fail(left)),
            ),
          ),
        ),
      );

      yield* Deferred.await(failing);
      const interrupting = yield* Effect.forkChild(Fiber.interrupt(creating));
      yield* Effect.yieldNow;
      yield* Deferred.succeed(fails, undefined);
      yield* Fiber.join(interrupting);

      const pending = yield* dueSandboxReleaseTombstones(
        { namespace: HOME.namespace, providers: [HOME.provider] },
        new Date(DELETED_AT),
        SANDBOX_RELEASE.SWEEP_LIMIT,
      );

      expect(pending.some((each) => each.instanceId === box)).toBe(true);
    }),
  );

  it.effect("deletes every due sandbox one session left in a single sweep", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({
        destroying: () => new Promise((resolve) => setImmediate(resolve)),
      });

      const sessionId = `wrun_${randomUUID()}`;
      const boxes = Array.from({ length: 6 }, () => `box_${randomUUID()}`);

      for (const name of boxes) sandboxes.stand({ name });

      yield* Database.use((db) =>
        db.insert(sandboxReleaseTombstoneTable).values(
          boxes.map((instanceId) => ({
            provider: MEMORY_PROVIDER,
            instanceId,
            sessionId,
            dueAt: new Date(DELETED_AT - 1),
          })),
        ),
      );

      yield* released(sandboxes, DELETED_AT);

      expect(boxes.filter((name) => sandboxes.state.sandboxes.has(name))).toEqual([]);
    }),
  );

  it.effect("leaves a release whose session another holds", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const box = `box_${randomUUID()}`;
      const savedAs = `snap_saved_${randomUUID()}`;
      sandboxes.stand({ name: box });
      const agentId = yield* openAgent();
      const sessionId = yield* savedOn(agentId, box, savedAs);
      yield* sessionHeldElsewhere(sessionId);
      yield* agentDeleted(agentId);

      yield* released(sandboxes, DELETED_AT);

      assert.deepEqual(
        {
          standing: sandboxes.state.sandboxes.has(box),
          saved: sandboxes.state.goneSnapshots.has(savedAs),
        },
        { standing: true, saved: false },
      );
    }),
  );
});

it.layer(getTestDB())("a deleted workspace's sandboxes", (it) => {
  it.effect("leave a session another holds to the release that holds it", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const box = `box_${randomUUID()}`;
      const sessionId = `wrun_${randomUUID()}`;
      sandboxes.stand({ name: box });
      yield* sessionHeldElsewhere(sessionId);

      yield* deletedWithWorkspace(
        { sessionSandboxes: sessionSandboxesLayer, keepAwake: (work) => work },
        [{ sessionId, provider: MEMORY_PROVIDER, instanceId: box }],
        [],
        { provider: MEMORY_PROVIDER, names: [] },
      ).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

      assert.equal(sandboxes.state.sandboxes.has(box), true);
    }),
  );

  it.effect("leave a snapshot another session still needs", () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox();
      const box = `box_${randomUUID()}`;
      const savedAs = `snap_saved_${randomUUID()}`;
      sandboxes.stand({ name: box });
      const source = yield* openAgent();
      const sessionId = yield* savedOn(source, box, savedAs);
      yield* openAgent(savedAs);
      const organizationId = yield* workspaceRunning(source, sessionId);

      const pending = yield* beforeWorkspaceDeletion(organizationId).pipe(
        Effect.provideService(SandboxRegistry, sandboxes.registry),
      );

      yield* Database.use((db) =>
        db.delete(organization).where(eq(organization.id, organizationId)),
      );

      yield* deletedWithWorkspace(
        { sessionSandboxes: sessionSandboxesLayer, keepAwake: (work) => work },
        pending.sessions,
        pending.seeds,
        pending.drives,
      ).pipe(Effect.provideService(SandboxRegistry, sandboxes.registry));

      const standing = sandboxes.state.sandboxes.has(box);
      yield* released(sandboxes, DELETED_AT);

      assert.deepEqual(
        { standing, gone: sandboxes.state.goneSnapshots.has(savedAs) },
        { standing: false, gone: false },
      );
    }),
  );
});
