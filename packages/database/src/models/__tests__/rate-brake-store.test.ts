import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";
import { getTestDB } from "../../testing/index.js";
import { pruneExpiredRateBrakes, recordRateBrakeHit } from "../rate-brake-store.js";

const T0 = new Date("2026-12-17T12:00:00.000Z");
const T_HALF = new Date("2026-12-17T12:00:30.000Z");
const T_END = new Date("2026-12-17T12:01:00.000Z");
const WINDOW_MS = 60_000;

it.layer(getTestDB())("rate brake store", (it) => {
  it.effect("counts weighted hits per bucket and subject and resets after window expiry", () =>
    Effect.gen(function* () {
      const base = {
        bucket: "events",
        subject: "user-1",
        windowMs: WINDOW_MS,
        maxRequestsPerWindow: 5,
      } as const;

      expect((yield* recordRateBrakeHit({ ...base, weight: 3, now: T0 })).allowed).toBe(true);
      expect((yield* recordRateBrakeHit({ ...base, weight: 2, now: T_HALF })).allowed).toBe(true);
      expect((yield* recordRateBrakeHit({ ...base, weight: 1, now: T_HALF })).allowed).toBe(false);
      expect((yield* recordRateBrakeHit({ ...base, weight: 1_000_000, now: T_HALF })).allowed).toBe(
        false,
      );

      expect(
        (yield* recordRateBrakeHit({ ...base, bucket: "other_bucket", weight: 5, now: T_HALF }))
          .allowed,
      ).toBe(true);
      expect(
        (yield* recordRateBrakeHit({ ...base, subject: "user-2", weight: 5, now: T_HALF })).allowed,
      ).toBe(true);

      expect((yield* recordRateBrakeHit({ ...base, weight: 5, now: T_END })).allowed).toBe(true);
      expect((yield* recordRateBrakeHit({ ...base, weight: 1, now: T_END })).allowed).toBe(false);
    }),
  );

  it.effect("prunes expired rows in bounded batches without removing active windows", () =>
    Effect.gen(function* () {
      const t1 = new Date("2026-12-17T10:00:10.000Z");
      const t2 = new Date("2026-12-17T10:00:20.000Z");
      const t3 = new Date("2026-12-17T10:00:50.000Z");
      const pruneAt = new Date("2026-12-17T10:01:30.000Z");

      yield* recordRateBrakeHit({
        bucket: "prune_test",
        subject: "expired-1",
        windowMs: WINDOW_MS,
        maxRequestsPerWindow: 1,
        weight: 1,
        now: t1,
      });
      yield* recordRateBrakeHit({
        bucket: "prune_test",
        subject: "expired-2",
        windowMs: WINDOW_MS,
        maxRequestsPerWindow: 1,
        weight: 1,
        now: t2,
      });
      yield* recordRateBrakeHit({
        bucket: "prune_test",
        subject: "active-1",
        windowMs: WINDOW_MS,
        maxRequestsPerWindow: 1,
        weight: 1,
        now: t3,
      });

      expect(yield* pruneExpiredRateBrakes(pruneAt, 1)).toBe(1);
      expect(yield* pruneExpiredRateBrakes(pruneAt, 10)).toBe(1);
      expect(yield* pruneExpiredRateBrakes(pruneAt, 10)).toBe(0);

      expect(
        (yield* recordRateBrakeHit({
          bucket: "prune_test",
          subject: "active-1",
          windowMs: WINDOW_MS,
          maxRequestsPerWindow: 1,
          weight: 1,
          now: pruneAt,
        })).allowed,
      ).toBe(false);
    }),
  );
});
