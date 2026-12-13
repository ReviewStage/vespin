import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { DateTime, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { getTestDB } from "../../testing/index.js";
import {
  type BaseSnapshotKey,
  baseSnapshotBuildFailed,
  baseSnapshotBuildOf,
  baseSnapshotBuilt,
  baseSnapshotExpired,
  claimBaseSnapshotBuild,
  readyBaseSnapshotFor,
} from "../base-snapshots.js";

const STALE = Duration.minutes(15);

const keyOf = (provider: string, provisionHash = "first", vcpus = 2): BaseSnapshotKey => ({
  provider,
  namespace: "",
  provisionHash,
  vcpus,
});

const claimed = (key: BaseSnapshotKey) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    return {
      claimedAt: now,
      won: yield* claimBaseSnapshotBuild(
        key,
        now,
        new Date(now.getTime() - Duration.toMillis(STALE)),
      ),
    };
  });

const built = (key: BaseSnapshotKey, snapshotId: string) =>
  Effect.gen(function* () {
    const { claimedAt } = yield* claimed(key);
    yield* TestClock.adjust(Duration.minutes(1));
    yield* baseSnapshotBuilt(key, claimedAt, yield* DateTime.nowAsDate, snapshotId);
  });

const chosenId = (key: BaseSnapshotKey) =>
  Effect.map(
    readyBaseSnapshotFor(key),
    Option.map((chosen) => chosen.snapshotId),
  );

it.layer(getTestDB())("a base snapshot", (it) => {
  it.effect("is built by one claim at a time, until that claim goes stale", () =>
    Effect.gen(function* () {
      const key = keyOf(randomUUID());

      assert.equal((yield* claimed(key)).won, true);
      assert.equal((yield* claimed(key)).won, false);
      yield* TestClock.adjust(Duration.sum(STALE, Duration.seconds(1)));
      assert.equal((yield* claimed(key)).won, true);
    }),
  );

  it.effect("is settled only by the claim that still holds it", () =>
    Effect.gen(function* () {
      const key = keyOf(randomUUID());
      const first = yield* claimed(key);
      yield* TestClock.adjust(Duration.sum(STALE, Duration.seconds(1)));
      yield* claimed(key);

      const settled = yield* baseSnapshotBuilt(
        key,
        first.claimedAt,
        yield* DateTime.nowAsDate,
        "snap_late",
      );

      assert.equal(settled, false);
      assert.deepEqual(yield* chosenId(key), Option.none());
    }),
  );

  it.effect("falls back to the provider's newest ready one of its size while its own builds", () =>
    Effect.gen(function* () {
      const provider = randomUUID();
      yield* built(keyOf(provider, "older"), "snap_older");
      yield* built(keyOf(provider, "previous"), "snap_previous");
      yield* built(keyOf(randomUUID(), "current"), "snap_other_provider");
      yield* built(
        { ...keyOf(provider, "current"), namespace: "pv000000-" },
        "snap_other_deployment",
      );
      const current = yield* claimed(keyOf(provider, "current"));

      assert.deepEqual(yield* chosenId(keyOf(provider, "current")), Option.some("snap_previous"));

      yield* built(keyOf(provider, "current", 4), "snap_current_four");

      assert.deepEqual(yield* chosenId(keyOf(provider, "current")), Option.some("snap_previous"));

      yield* baseSnapshotBuilt(
        keyOf(provider, "current"),
        current.claimedAt,
        yield* DateTime.nowAsDate,
        "snap_current",
      );

      assert.deepEqual(yield* chosenId(keyOf(provider, "current")), Option.some("snap_current"));
    }),
  );

  it.effect("leaves a provider with none ready to wait for its first build", () =>
    Effect.gen(function* () {
      const key = keyOf(randomUUID());
      const { claimedAt } = yield* claimed(key);

      assert.deepEqual(yield* chosenId(key), Option.none());

      yield* baseSnapshotBuildFailed(
        key,
        claimedAt,
        yield* DateTime.nowAsDate,
        "provisioning exited 1",
      );

      assert.deepEqual(yield* chosenId(key), Option.none());
      assert.deepEqual(
        Option.map(yield* baseSnapshotBuildOf(key), ({ state, failure }) => ({ state, failure })),
        Option.some({ state: "failed", failure: "provisioning exited 1" }),
      );
    }),
  );

  it.effect("is built again at once when its build failed, as a new generation", () =>
    Effect.gen(function* () {
      const key = keyOf(randomUUID());
      const first = yield* claimed(key);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* baseSnapshotBuildFailed(key, first.claimedAt, yield* DateTime.nowAsDate, "refused");
      yield* TestClock.adjust(Duration.seconds(1));

      const again = yield* claimed(key);

      expect(again.won).toBe(true);
      expect(
        Option.map(yield* baseSnapshotBuildOf(key), ({ state, buildStartedAt, failure }) => ({
          state,
          buildStartedAt,
          failure,
        })),
      ).toEqual(Option.some({ state: "building", buildStartedAt: again.claimedAt, failure: null }));
      expect(again.claimedAt).not.toEqual(first.claimedAt);
      expect((yield* claimed(key)).won).toBe(false);
    }),
  );

  it.effect(
    "refuses a late copy of a build request once the build it raced failed, and claims a fresh one at once",
    () =>
      Effect.gen(function* () {
        const key = keyOf(randomUUID());
        const startedAt = yield* DateTime.nowAsDate;
        const staleBefore = new Date(startedAt.getTime() - Duration.toMillis(STALE));

        expect(yield* claimBaseSnapshotBuild(key, startedAt, staleBefore, null)).toBe(true);

        yield* TestClock.adjust(Duration.seconds(1));
        yield* baseSnapshotBuildFailed(key, startedAt, yield* DateTime.nowAsDate, "refused");
        yield* TestClock.adjust(Duration.seconds(1));
        const now = yield* DateTime.nowAsDate;
        const later = new Date(now.getTime() - Duration.toMillis(STALE));

        const failedAt = Option.map(yield* baseSnapshotBuildOf(key), ({ updatedAt }) => updatedAt);

        expect(yield* claimBaseSnapshotBuild(key, now, later, null)).toBe(false);
        expect(yield* claimBaseSnapshotBuild(key, now, later, startedAt)).toBe(false);
        expect(Option.isSome(failedAt)).toBe(true);
        expect(yield* claimBaseSnapshotBuild(key, now, later, Option.getOrThrow(failedAt))).toBe(
          true,
        );
      }),
  );

  it.effect("is built again at once when it expired", () =>
    Effect.gen(function* () {
      const key = keyOf(randomUUID());
      yield* built(key, "snap_expiring");

      const expired = yield* baseSnapshotExpired(
        { provider: key.provider, namespace: key.namespace },
        "snap_expiring",
        yield* DateTime.nowAsDate,
      );

      assert.deepEqual(expired, [key]);
      assert.deepEqual(yield* chosenId(key), Option.none());
      assert.equal((yield* claimed(key)).won, true);
    }),
  );
});
