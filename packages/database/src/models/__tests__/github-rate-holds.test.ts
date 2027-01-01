import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { Redis } from "../../core/redis.js";
import { testRedis } from "../../testing/redis.js";
import {
  holdGitHubIdentity,
  liftGitHubRateHold,
  readGitHubRateHold,
} from "../github-rate-holds.js";

const MINUTE_MS = 60_000;
const WAITS = [MINUTE_MS, 2 * MINUTE_MS, 4 * MINUTE_MS] as const;
const REMEMBERED_MS = 15 * MINUTE_MS;

layer(testRedis)("a GitHub identity's shared rate hold", (it) => {
  const heldAt = (identity: string, now: number) =>
    holdGitHubIdentity(identity, new Date(now), WAITS, new Date(now - REMEMBERED_MS));

  it.effect("waits longer at each refusal after a hold ended, up to the last wait", () =>
    Effect.gen(function* () {
      const identity = randomUUID();
      let now = Date.now();
      const strikes = [];

      for (const wait of [...WAITS, WAITS[2]]) {
        const held = yield* heldAt(identity, now);
        assert.deepEqual(held.heldUntil, new Date(now + wait));
        assert.deepEqual(yield* readGitHubRateHold(identity), held);
        strikes.push(held.strikes);
        now = held.heldUntil.getTime();
      }

      assert.deepEqual(strikes, [1, 2, 3, 4]);
    }),
  );

  it.effect("refusals during a hold are one strike and never shorten it", () =>
    Effect.gen(function* () {
      const identity = randomUUID();
      const now = Date.now();
      const longer = new Date(now + 10 * MINUTE_MS);
      const forgotten = new Date(now - REMEMBERED_MS);
      yield* holdGitHubIdentity(identity, new Date(now), [10 * MINUTE_MS], forgotten);

      const held = yield* Effect.all(
        Array.from({ length: 5 }, () => heldAt(identity, now + 1)),
        { concurrency: "unbounded" },
      );

      assert.deepEqual(
        held,
        Array.from({ length: 5 }, () => ({ heldUntil: longer, strikes: 1 })),
      );
    }),
  );

  it.effect("is remembered past its end, then forgotten", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const identity = randomUUID();
      yield* heldAt(identity, Date.now());

      const [key] = yield* use((client) => client.keys(`*${identity}`));
      assert.ok(key !== undefined);
      const left = yield* use((client) => client.pttl(key));
      const expected = MINUTE_MS + REMEMBERED_MS;
      assert.ok(left > expected - MINUTE_MS / 2 && left <= expected, `${left} ms left`);

      yield* use((client) => client.pexpireat(key, 1));
      assert.equal(yield* readGitHubRateHold(identity), undefined);
      assert.equal((yield* heldAt(identity, Date.now())).strikes, 1);
    }),
  );

  it.effect("lifts only once it has ended", () =>
    Effect.gen(function* () {
      const identity = randomUUID();
      const held = yield* heldAt(identity, Date.now());

      yield* liftGitHubRateHold(identity, new Date(held.heldUntil.getTime() - 1));
      assert.deepEqual(yield* readGitHubRateHold(identity), held);
      yield* liftGitHubRateHold(identity, held.heldUntil);
      assert.equal(yield* readGitHubRateHold(identity), undefined);
    }),
  );
});
