import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { device } from "../../schemas/device.js";
import { HOST_SANDBOX_STATE, hostSandboxTable } from "../../schemas/host-sandbox.js";
import {
  deviceDb,
  getTestDB,
  hostSandboxOn,
  migrationStatements,
  openAccounts,
  openAgentOnOwnTask,
  openHost,
  openWorkspace,
} from "../../testing/index.js";
import { removeMachine } from "../device-store.js";
import {
  claimIdleHostSandbox,
  hostMachineOf,
  hostSandboxesWantedOn,
  hostSandboxNamed,
  markHostSandboxStarted,
  markHostSandboxStoppedInRun,
  recordHostSandbox,
  reopenHostSandboxIdleClaim,
} from "../host-sandboxes.js";
import { enrollOwnDevice, removeHost } from "../host-store.js";

const REMOVED_HOSTS_MIGRATION = "20261211034517_agent_sandbox_release_attempt";

const BACKFILL = 'UPDATE "host_sandbox"';

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(REMOVED_HOSTS_MIGRATION);
  const filling = statements.filter((statement) => statement.startsWith(BACKFILL));

  assert.equal(filling.length, 2);
  yield* Effect.forEach(filling, (statement) => client.unsafe(statement));
});

const wantedOf = (name: string) =>
  Effect.map(
    hostSandboxNamed(name),
    Option.map((row) => row.desiredState),
  );

const enrolledOn = (userId: string, machineId: string) =>
  Effect.gen(function* () {
    const id = randomUUID();

    yield* enrollOwnDevice(yield* memberDb(userId), {
      id,
      version: "0.5.0",
      secretHash: `secret-${randomUUID()}`,
      machineId,
      machine: { name: "Air", platform: DEVICE_PLATFORM.DARWIN, arch: DEVICE_ARCH.ARM64 },
    });

    return id;
  });

it.layer(getTestDB())("host sandboxes", (it) => {
  it.effect("are found by name, the deleted among them", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const sessionId = randomUUID();
      const running = hostSandboxOn(host, { sessionId });

      const deleted = {
        ...hostSandboxOn(host, { sessionId }),
        desiredState: HOST_SANDBOX_STATE.DELETED,
      };

      yield* recordHostSandbox(running);
      yield* recordHostSandbox(deleted);

      assert.deepEqual(yield* hostSandboxNamed(deleted.name), Option.some(deleted));
    }),
  );

  it.effect("and their machine are read only by the user who owns them", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const theirs = hostSandboxOn(host, { sessionId: randomUUID() });

      yield* recordHostSandbox(theirs);

      assert.deepEqual(
        yield* hostSandboxesWantedOn(yield* deviceDb(owner, host.deviceId), [theirs.name]),
        [{ name: theirs.name, desiredState: theirs.desiredState }],
      );
      assert.deepEqual(
        yield* hostSandboxesWantedOn(yield* deviceDb(other, host.deviceId), [theirs.name]),
        [],
      );
      assert.ok(Option.isSome(yield* hostMachineOf(owner, host.deviceId)));
      assert.deepEqual(yield* hostMachineOf(other, host.deviceId), Option.none());
    }),
  );

  it.effect(
    "have a machine whose VMs stand unavailable for a reason this build does not know read as refusing with no reason",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const host = yield* openHost(owner);
        yield* Database.use((db) =>
          db
            .update(device)
            .set({ vmsUnavailable: sql`'no-nested-virtualization'` })
            .where(eq(device.id, host.deviceId)),
        );

        const { refusesVms, vmsUnavailable } = Option.getOrThrow(
          yield* hostMachineOf(owner, host.deviceId),
        );

        assert.deepEqual(
          { refusesVms, vmsUnavailable },
          { refusesVms: true, vmsUnavailable: null },
        );
      }),
  );

  it.effect("are claimed stopped only while idle, and handed back only in the same run", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const idle = hostSandboxOn(host, { sessionId: randomUUID() });
      const usedSince = hostSandboxOn(host, { sessionId: randomUUID() });
      const before = new Date(idle.lastUsedAt.getTime() + 60_000);
      const woken = new Date(before.getTime() + 60_000);

      yield* recordHostSandbox(idle);
      yield* recordHostSandbox({ ...usedSince, lastUsedAt: before });

      const claims = [
        yield* claimIdleHostSandbox(idle.name, before),
        yield* claimIdleHostSandbox(idle.name, before),
        yield* claimIdleHostSandbox(usedSince.name, before),
      ];

      const handedBack = yield* reopenHostSandboxIdleClaim(idle.name, idle.startedAt);
      yield* claimIdleHostSandbox(idle.name, before);
      yield* markHostSandboxStarted(idle.name, woken, null);
      const afterWake = yield* reopenHostSandboxIdleClaim(idle.name, idle.startedAt);
      const stopOverWake = yield* markHostSandboxStoppedInRun(idle.name, idle.startedAt);

      assert.deepEqual(claims, [true, false, false]);
      assert.deepEqual([handedBack, afterWake, stopOverWake], [true, false, false]);
      assert.equal(
        Option.map(yield* hostSandboxNamed(idle.name), (row) => row.desiredState).pipe(
          Option.getOrUndefined,
        ),
        HOST_SANDBOX_STATE.RUNNING,
      );
    }),
  );

  it.effect.each([
    ["host", removeHost],
    ["machine", removeMachine],
  ] as const)(
    "are wanted deleted once their %s is removed, and only by the account that owns it",
    ([, remove]) =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const deviceId = yield* enrolledOn(owner, randomUUID());
        const organizationId = yield* openWorkspace(owner);
        const theirs = hostSandboxOn({ userId: owner, deviceId, organizationId }, {});
        yield* recordHostSandbox(theirs);

        yield* remove(yield* memberDb(other), deviceId);
        const byOther = yield* wantedOf(theirs.name);
        yield* remove(yield* memberDb(owner), deviceId);

        assert.deepEqual(byOther, Option.some(HOST_SANDBOX_STATE.RUNNING));
        assert.deepEqual(yield* wantedOf(theirs.name), Option.some(HOST_SANDBOX_STATE.DELETED));
      }),
  );

  it.effect("move with their Mac when it joins again under a new id", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const machineId = "c".repeat(64);
      const before = yield* enrolledOn(owner, machineId);
      const organizationId = yield* openWorkspace(owner);
      const kept = hostSandboxOn({ userId: owner, deviceId: before, organizationId }, {});
      yield* recordHostSandbox(kept);

      const after = yield* enrolledOn(owner, machineId);

      assert.deepEqual(
        yield* hostSandboxNamed(kept.name),
        Option.some({ ...kept, deviceId: after }),
      );
    }),
  );

  it.effect(
    "left on a Mac removed before removal marked them are wanted deleted, and those a fold left behind follow their agent",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const organizationId = yield* openWorkspace(owner);
        const machineId = "d".repeat(64);
        const foldedFrom = yield* enrolledOn(owner, machineId);
        const agentId = yield* openAgentOnOwnTask(owner, organizationId);
        yield* Database.use((db) =>
          db.update(agentTable).set({ deviceId: foldedFrom }).where(eq(agentTable.id, agentId)),
        );

        const leftBehind = hostSandboxOn(
          { userId: owner, deviceId: foldedFrom, organizationId },
          { agentId },
        );

        yield* recordHostSandbox(leftBehind);
        const foldedInto = yield* enrolledOn(owner, machineId);
        yield* Database.use((db) =>
          db
            .update(hostSandboxTable)
            .set({ deviceId: foldedFrom })
            .where(eq(hostSandboxTable.name, leftBehind.name)),
        );

        const removed = yield* enrolledOn(owner, "e".repeat(64));
        const onRemoved = hostSandboxOn({ userId: owner, deviceId: removed, organizationId }, {});
        yield* recordHostSandbox(onRemoved);
        yield* Database.use((db) =>
          db.update(device).set({ removedAt: new Date() }).where(eq(device.id, removed)),
        );

        yield* runBackfill;

        assert.deepEqual(
          yield* hostSandboxNamed(leftBehind.name),
          Option.some({ ...leftBehind, deviceId: foldedInto }),
        );
        assert.deepEqual(yield* wantedOf(onRemoved.name), Option.some(HOST_SANDBOX_STATE.DELETED));
      }),
  );
});
