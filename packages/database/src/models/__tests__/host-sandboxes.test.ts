import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { device } from "../../schemas/device.js";
import { HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { getTestDB, hostSandboxOn, openAccounts, openHost } from "../../testing/index.js";
import {
  claimIdleHostSandbox,
  hostMachineOf,
  hostSandboxesOnDevice,
  hostSandboxNamed,
  markHostSandboxStarted,
  markHostSandboxStoppedInRun,
  recordHostSandbox,
  reopenHostSandboxIdleClaim,
} from "../host-sandboxes.js";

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

      assert.deepEqual(yield* hostSandboxesOnDevice(owner, host.deviceId), [theirs]);
      assert.deepEqual(yield* hostSandboxesOnDevice(other, host.deviceId), []);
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
});
