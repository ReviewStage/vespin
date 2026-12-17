import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { noDatabase } from "@repo/database/testing/no-database";
import { Duration, Effect, Logger } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { createRateBrake, RATE_BRAKE_BUCKET } from "./rate-brake.js";

it.layer(getTestDB())("shared rate brake", (it) => {
  it.effect("shares limits across separate instances and resets after window expiry", () =>
    Effect.gen(function* () {
      const config = {
        bucket: RATE_BRAKE_BUCKET.GITHUB_TOKEN_SAVE,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 2,
        maxTrackedUsers: 10,
      } as const;

      const instanceA = createRateBrake(config);
      const instanceB = createRateBrake(config);

      expect(yield* instanceA.check("user-1")).toBe(true);
      expect(yield* instanceB.check("user-1")).toBe(true);
      expect(yield* instanceA.check("user-1")).toBe(false);

      yield* TestClock.adjust(Duration.minutes(1));

      expect(yield* instanceB.check("user-1")).toBe(true);
    }),
  );

  it.effect("isolates counts between distinct buckets", () =>
    Effect.gen(function* () {
      const saveBrake = createRateBrake({
        bucket: RATE_BRAKE_BUCKET.PROVIDER_KEY_SAVE,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 1,
        maxTrackedUsers: 10,
      });

      const pollBrake = createRateBrake({
        bucket: RATE_BRAKE_BUCKET.PROVIDER_KEY_DEVICE_POLL,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 1,
        maxTrackedUsers: 10,
      });

      expect(yield* saveBrake.check("user-1")).toBe(true);
      expect(yield* saveBrake.check("user-1")).toBe(false);
      expect(yield* pollBrake.check("user-1")).toBe(true);
    }),
  );

  it.effect("does not grant a second quota if the database fails mid-window", () =>
    Effect.gen(function* () {
      const brake = createRateBrake({
        bucket: RATE_BRAKE_BUCKET.DEVICE_PAIRING_START,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 2,
        maxTrackedUsers: 10,
      });

      expect(yield* brake.check("user-blip")).toBe(true);
      expect(yield* brake.check("user-blip")).toBe(true);

      expect(
        yield* brake
          .check("user-blip")
          .pipe(Effect.provide(noDatabase), Effect.provide(Logger.layer([]))),
      ).toBe(false);
    }),
  );
});

it.layer(noDatabase)("rate brake fallback on store failure", (it) => {
  it.effect("evicts only the oldest user instead of clearing every active window", () =>
    Effect.gen(function* () {
      const brake = createRateBrake({
        bucket: RATE_BRAKE_BUCKET.LINK_PREVIEW_READ,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 1,
        maxTrackedUsers: 2,
      });

      expect(yield* brake.check("user-oldest")).toBe(true);
      yield* TestClock.adjust(Duration.seconds(10));
      expect(yield* brake.check("user-recent")).toBe(true);
      yield* TestClock.adjust(Duration.seconds(10));
      expect(yield* brake.check("user-newest")).toBe(true);

      expect(yield* brake.check("user-recent")).toBe(false);
      expect(yield* brake.check("user-newest")).toBe(false);
      expect(yield* brake.check("user-oldest")).toBe(true);
    }).pipe(Effect.provide(Logger.layer([]))),
  );

  it.effect("sweeps expired fallback entries before evicting active ones", () =>
    Effect.gen(function* () {
      const brake = createRateBrake({
        bucket: RATE_BRAKE_BUCKET.EVENTS,
        windowMs: Duration.toMillis(Duration.minutes(1)),
        maxRequestsPerWindow: 1,
        maxTrackedUsers: 2,
      });

      expect(yield* brake.check("user-expiring")).toBe(true);
      yield* TestClock.adjust(Duration.seconds(40));
      expect(yield* brake.check("user-active")).toBe(true);
      yield* TestClock.adjust(Duration.seconds(30));

      expect(yield* brake.check("user-new")).toBe(true);
      expect(yield* brake.check("user-active")).toBe(false);
    }).pipe(Effect.provide(Logger.layer([]))),
  );
});
