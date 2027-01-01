import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { Redis } from "../../core/redis.js";
import { device } from "../../schemas/device.js";
import {
  getTestDB,
  openAccounts,
  openAgentOnOwnTask,
  openHost,
  openWorkspace,
} from "../../testing/index.js";
import {
  hostWorkspaceSeed,
  hostWorkspaceSeedFailures,
  hostWorkspaceSeedKeyOfMac,
  hostWorkspaceSeedKeysOfWorkspace,
  recordHostWorkspaceSeedFailures,
  recordHostWorkspaceSeedImage,
  recordHostWorkspaceSeedLost,
  recordHostWorkspaceSeedPublished,
} from "../host-workspace-seeds.js";

const openSeedingMac = (userId: string) =>
  Effect.gen(function* () {
    const host = yield* openHost(userId);
    yield* Database.use((db) =>
      db
        .update(device)
        .set({ capabilities: [DEVICE_CAPABILITY.VM_SEEDS] })
        .where(eq(device.id, host.deviceId)),
    );

    return host;
  });

const BUILT = new Date("2026-12-10T12:00:00Z");
const REBUILT = new Date("2026-12-10T13:00:00Z");
const KEPT_FOR = Duration.hours(24);

it.layer(getTestDB())("a Mac's workspace seeds", (it) => {
  it.effect("are warmed for the workspace the Mac's owner last started an agent in", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const mac = yield* openSeedingMac(owner);
      yield* openAgentOnOwnTask(owner, mac.organizationId);
      yield* TestClock.adjust("1 minute");
      const newer = yield* openWorkspace(owner);
      const long = new Date(0);

      expect(yield* hostWorkspaceSeedKeyOfMac(owner, mac.deviceId)).toEqual(Option.some(mac));
      expect(yield* hostWorkspaceSeedKeysOfWorkspace(mac.organizationId, long)).toEqual([mac]);
      expect(yield* hostWorkspaceSeedKeysOfWorkspace(newer, long)).toEqual([]);

      yield* openAgentOnOwnTask(owner, newer);

      expect(yield* hostWorkspaceSeedKeyOfMac(owner, mac.deviceId)).toEqual(
        Option.some({ ...mac, organizationId: newer }),
      );
      expect(yield* hostWorkspaceSeedKeyOfMac(other, mac.deviceId)).toEqual(Option.none());
    }),
  );

  it.effect("are warmed only on Macs that keep seeds and were seen lately", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const seedless = yield* openHost(other);
      const mac = yield* openSeedingMac(owner);

      const [seen] = yield* Database.use((db) =>
        db.select({ at: device.lastSeenAt }).from(device).where(eq(device.id, mac.deviceId)),
      );

      if (seen === undefined) return yield* Effect.die("the Mac just opened is gone");
      const after = new Date(seen.at.getTime() + 1);

      expect(yield* hostWorkspaceSeedKeyOfMac(other, seedless.deviceId)).toEqual(Option.none());
      expect(yield* hostWorkspaceSeedKeysOfWorkspace(mac.organizationId, seen.at)).toEqual([mac]);
      expect(yield* hostWorkspaceSeedKeysOfWorkspace(mac.organizationId, after)).toEqual([]);
    }),
  );

  it.effect("keep the newest generation, never a stale build published after it", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);

      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 2,
        base: "seed-2.raw",
        repositories: ["Acme/Relay", "acme/monolith", "acme/relay"],
        sizeBytes: 6_000_000_000,
        imageDigest: "sha256:pinned",
        at: REBUILT,
      });
      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 1,
        base: "seed-1.raw",
        repositories: ["acme/relay"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: BUILT,
      });

      assert.deepEqual(
        yield* hostWorkspaceSeed(host),
        Option.some({
          generation: 2,
          base: "seed-2.raw",
          repositories: ["acme/monolith", "acme/relay"],
          sizeBytes: 6_000_000_000,
          imageDigest: "sha256:pinned",
          publishedAt: REBUILT,
        }),
      );
    }),
  );

  it.effect("forget what a lost base held, but not a newer base published since", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);

      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 2,
        base: "seed-2.raw",
        repositories: ["acme/relay"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: REBUILT,
      });
      yield* recordHostWorkspaceSeedLost(host, "seed-1.raw");

      assert.deepEqual(
        Option.map(yield* hostWorkspaceSeed(host), (seed) => seed.repositories),
        Option.some(["acme/relay"]),
      );

      yield* recordHostWorkspaceSeedLost(host, "seed-2.raw");

      assert.deepEqual(
        Option.map(yield* hostWorkspaceSeed(host), (seed) => [
          seed.generation,
          seed.repositories,
          seed.imageDigest,
        ]),
        Option.some([2, [], null]),
      );
    }),
  );

  it.effect("take a new image in place, but not one a replaced base was opened on", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);

      const imageOf = Effect.map(
        hostWorkspaceSeed(host),
        Option.map(({ generation, imageDigest }) => ({ generation, imageDigest })),
      );

      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 2,
        base: "seed-2.raw",
        repositories: ["acme/relay"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: BUILT,
      });
      yield* recordHostWorkspaceSeedImage(host, "seed-1.raw", "sha256:late");
      expect(yield* imageOf).toEqual(Option.some({ generation: 2, imageDigest: "sha256:pinned" }));

      yield* recordHostWorkspaceSeedImage(host, "seed-2.raw", "sha256:newer");
      expect(yield* imageOf).toEqual(Option.some({ generation: 2, imageDigest: "sha256:newer" }));
    }),
  );

  it.effect("are read and changed only by the user who owns the Mac", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const stranger = { ...host, userId: other };

      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 1,
        base: "seed-1.raw",
        repositories: ["acme/relay"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: BUILT,
      });
      yield* recordHostWorkspaceSeedFailures(
        host,
        [{ repository: "acme/monolith", failure: "fatal: early EOF" }],
        KEPT_FOR,
      );

      yield* recordHostWorkspaceSeedImage(stranger, "seed-1.raw", "sha256:theirs");

      assert.deepEqual(yield* hostWorkspaceSeed(stranger), Option.none());
      expect(Option.map(yield* hostWorkspaceSeed(host), (seed) => seed.imageDigest)).toEqual(
        Option.some("sha256:pinned"),
      );
      assert.deepEqual(yield* hostWorkspaceSeedFailures(stranger), []);
    }),
  );

  it.effect(
    "keep a failure apart from the base, the latest winning, until the repository lands in one",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const host = yield* openHost(owner);

        yield* recordHostWorkspaceSeedFailures(
          host,
          [
            { repository: "Acme/Monolith", failure: "the clone timed out" },
            { repository: "acme/monolith", failure: "fatal: early EOF" },
            { repository: "acme/relay", failure: "404" },
          ],
          KEPT_FOR,
        );

        assert.deepEqual(yield* hostWorkspaceSeedFailures(host), [
          { repository: "acme/monolith", failure: "fatal: early EOF" },
          { repository: "acme/relay", failure: "404" },
        ]);
        assert.deepEqual(yield* hostWorkspaceSeed(host), Option.none());

        yield* recordHostWorkspaceSeedPublished({
          ...host,
          generation: 1,
          base: "seed-1.raw",
          repositories: ["acme/monolith"],
          sizeBytes: 1_000,
          imageDigest: "sha256:pinned",
          at: REBUILT,
        });

        assert.deepEqual(yield* hostWorkspaceSeedFailures(host), [
          { repository: "acme/relay", failure: "404" },
        ]);
      }),
  );

  it.effect("forget each failure once it was kept for as long as asked", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const host = yield* openHost(owner);
      const { use } = yield* Redis;
      const monolith = { repository: "acme/monolith", failure: "fatal: early EOF" };
      const relay = { repository: "acme/relay", failure: "the clone timed out" };

      yield* recordHostWorkspaceSeedFailures(host, [monolith], Duration.hours(1));
      yield* recordHostWorkspaceSeedFailures(host, [relay], KEPT_FOR);

      const [key = "", ...rest] = yield* use((client) => client.keys(`*${host.deviceId}*`));
      expect(rest).toEqual([]);

      const [first = 0, second = 0] = yield* use((client) =>
        client.hpttl(key, [monolith.repository, relay.repository]),
      );

      expect(first).toBeGreaterThan(Duration.toMillis("59 minutes"));
      expect(first).toBeLessThanOrEqual(Duration.toMillis("1 hour"));
      expect(second).toBeGreaterThan(Duration.toMillis("23 hours"));
      expect(second).toBeLessThanOrEqual(Duration.toMillis(KEPT_FOR));

      yield* use((client) => client.hpexpireat(key, monolith.repository, 1));
      expect(yield* hostWorkspaceSeedFailures(host)).toEqual([relay]);
    }),
  );

  it.effect("keep one Mac's or workspace's failures apart from another's", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const host = yield* openHost(owner);
      const failure = { repository: "acme/relay", failure: "fatal: early EOF" };

      const others = [
        { ...host, deviceId: (yield* openHost(owner)).deviceId },
        { ...host, organizationId: yield* openWorkspace(owner) },
        { ...host, userId: other },
      ];

      yield* Effect.forEach([host, ...others], (key) =>
        recordHostWorkspaceSeedFailures(key, [failure], KEPT_FOR),
      );
      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 1,
        base: "seed-1.raw",
        repositories: ["acme/relay"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: BUILT,
      });

      expect(yield* hostWorkspaceSeedFailures(host)).toEqual([]);
      expect(yield* Effect.forEach(others, hostWorkspaceSeedFailures)).toEqual([
        [failure],
        [failure],
        [failure],
      ]);
    }),
  );
});
