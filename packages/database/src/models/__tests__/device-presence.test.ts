import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { DEVICE_CAPABILITY, HOST_UPDATE } from "@repo/features/device-agent-wire";
import { eq, sql } from "drizzle-orm";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { device } from "../../schemas/device.js";
import { hostSandboxTable } from "../../schemas/host-sandbox.js";
import { deviceDb, getTestDB, hostSandboxOn, openAccounts, openHost } from "../../testing/index.js";
import { recordDeviceBeat, withLatestBeat } from "../device-presence.js";
import {
  beatDevice,
  devicesNamed,
  devicesSeenSince,
  hostAwayDue,
  hostsOverdueAway,
  markHostAway,
  placedDevices,
} from "../device-store.js";
import { hostMachineOf, idleHostSandboxes } from "../host-sandboxes.js";
import { hostsOf } from "../host-store.js";
import { hostWorkspaceSeedKeysOfWorkspace } from "../host-workspace-seeds.js";

const FRESH_MS = 60_000;

const rowOf = (id: string) =>
  Effect.flatMap(
    Database.use((db) =>
      db
        .select({
          version: sql<string>`${device}.xmin::text`,
          lastSeenAt: device.lastSeenAt,
          updatePhase: device.updatePhase,
        })
        .from(device)
        .where(eq(device.id, id)),
    ),
    ([row]) => (row === undefined ? Effect.die("the device is gone") : Effect.succeed(row)),
  );

const beat = (userId: string, id: string) =>
  Effect.flatMap(deviceDb(userId, id), (db) => beatDevice(db));

const later = (seconds: number) =>
  Effect.andThen(
    TestClock.adjust(Duration.seconds(seconds)),
    Effect.map(Clock.currentTimeMillis, (now) => new Date(now)),
  );

it.layer(getTestDB())("a device's beats", (it) => {
  it.effect("are read by every presence read and leave an online host's row unwritten", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const db = yield* memberDb(owner);
      yield* Database.use((all) =>
        all.update(device).set({ secretHash: randomUUID() }).where(eq(device.id, host.deviceId)),
      );
      const before = yield* rowOf(host.deviceId);

      const beatAt = yield* later(600);
      expect(Option.isSome(yield* beat(owner, host.deviceId))).toBe(true);

      expect(yield* rowOf(host.deviceId)).toEqual(before);
      expect((yield* devicesNamed([host.deviceId])).get(host.deviceId)?.lastSeenAt).toEqual(beatAt);
      expect((yield* devicesSeenSince(db, beatAt)).map(({ id }) => id)).toEqual([host.deviceId]);
      expect((yield* hostsOf(db)).map((row) => row.lastSeenAt)).toEqual([beatAt]);
      expect(yield* hostAwayDue(host.deviceId)).toEqual(Option.some(beatAt));
      expect(
        Option.map(yield* hostMachineOf(owner, host.deviceId), (machine) => machine.lastSeenAt),
      ).toEqual(Option.some(beatAt));

      const overdue = yield* hostsOverdueAway(beatAt.getTime(), 1_000);
      expect(overdue.map(({ id }) => id)).not.toContain(host.deviceId);
    }),
  );

  it.effect("keep a host's idle VMs and workspace seeds in the sweeps until they stop", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const sandbox = hostSandboxOn(host, {});
      const teammates = { ...hostSandboxOn(host, {}), userId: other };
      yield* Database.use((db) => db.insert(hostSandboxTable).values([sandbox, teammates]));
      yield* Database.use((db) =>
        db
          .update(device)
          .set({ capabilities: [DEVICE_CAPABILITY.RUNS_VMS, DEVICE_CAPABILITY.VM_SEEDS] })
          .where(eq(device.id, host.deviceId)),
      );
      const idleBefore = new Date(sandbox.lastUsedAt.getTime() + 1);

      const swept = (since: Date) =>
        Effect.all({
          idle: Effect.map(idleHostSandboxes(idleBefore, since, 1_000), (rows) =>
            [sandbox, teammates].filter((vm) => rows.some(({ name }) => name === vm.name)),
          ),
          seeds: Effect.map(
            hostWorkspaceSeedKeysOfWorkspace(host.organizationId, since),
            (keys) => keys.length,
          ),
        });

      const beatAt = yield* later(600);
      expect(yield* swept(beatAt)).toEqual({ idle: [], seeds: 0 });
      yield* beat(owner, host.deviceId);
      expect(yield* swept(beatAt)).toEqual({ idle: [sandbox, teammates], seeds: 1 });
      expect(yield* swept(new Date(beatAt.getTime() + 1))).toEqual({ idle: [], seeds: 0 });
    }),
  );

  it.effect("are kept on the row once they stop, and again as the host returns", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const { deviceId } = yield* openHost(owner);
      const placed = Effect.map(placedDevices([deviceId]), (all) => all.get(deviceId)?.seenAt);
      const lastBeat = yield* later(600);
      yield* beat(owner, deviceId);

      const early = yield* later(30);
      expect(yield* markHostAway(deviceId, early.getTime(), FRESH_MS)).toBe(false);
      expect(yield* placed).toEqual(early);

      const gone = yield* later(30);
      expect(yield* markHostAway(deviceId, gone.getTime(), FRESH_MS)).toBe(true);
      expect((yield* rowOf(deviceId)).lastSeenAt).toEqual(lastBeat);
      expect(yield* placed).toEqual(lastBeat);

      const returned = yield* later(3_600);
      yield* beat(owner, deviceId);
      expect((yield* rowOf(deviceId)).lastSeenAt).toEqual(returned);
      expect(yield* hostAwayDue(deviceId)).toEqual(Option.some(returned));
    }),
  );

  it.effect("write the row when the host's update moves, and only then", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const { deviceId } = yield* openHost(owner);
      const db = yield* deviceDb(owner, deviceId);
      const [update] = Object.values(HOST_UPDATE);

      yield* beatDevice(db, { update });
      const moved = yield* rowOf(deviceId);
      expect(moved.updatePhase).toBe(update);

      yield* beatDevice(db, { update });
      expect(yield* rowOf(deviceId)).toEqual(moved);

      yield* beatDevice(db, {});
      expect((yield* rowOf(deviceId)).updatePhase).toBeNull();
    }),
  );

  it.effect("never move another account's device", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const { deviceId } = yield* openHost(owner);
      const { lastSeenAt } = yield* rowOf(deviceId);

      yield* later(600);
      expect(yield* beat(other, deviceId)).toEqual(Option.none());

      expect((yield* devicesNamed([deviceId])).get(deviceId)?.lastSeenAt).toEqual(lastSeenAt);
      expect(yield* devicesSeenSince(yield* memberDb(other), new Date(0))).toEqual([]);
    }),
  );

  it.effect("are kept apart by account, though two name one device", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const id = randomUUID();
      const never = new Date(0);
      const beatAt = yield* later(600);
      yield* recordDeviceBeat({ userId: other, id }, beatAt);

      const seen = yield* withLatestBeat([
        { userId: owner, id, lastSeenAt: never },
        { userId: other, id, lastSeenAt: never },
      ]);

      expect(seen.map(({ lastSeenAt }) => lastSeenAt)).toEqual([never, beatAt]);
    }),
  );
});
