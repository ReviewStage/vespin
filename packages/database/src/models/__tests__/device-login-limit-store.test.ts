import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { layer } from "@effect/vitest";
import { Effect } from "effect";
import { Redis } from "../../core/redis.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { testRedis } from "../../testing/redis.js";
import { deviceLoginLimitedUntil, recordDeviceLoginLimit } from "../device-login-limit-store.js";

const CLAUDE = CONVERSATION_RUNTIME.CLAUDE_CODE;
const HOUR_MS = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS);

layer(testRedis)("a machine's own login's usage limit", (it) => {
  it.effect(
    "a named reset replaces the standing one, a guess does not, and each harness has its own",
    () =>
      Effect.gen(function* () {
        const owner = randomUUID();
        const id = randomUUID();
        const [one, three, five] = [inHours(1), inHours(3), inHours(5)];
        const limitedUntil = deviceLoginLimitedUntil(owner, id, CLAUDE);

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: three, named: false });
        assert.deepEqual(yield* limitedUntil, three, "guessed first");

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: one, named: true });
        assert.deepEqual(yield* limitedUntil, one, "named over a guess");

        yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt: five, named: false });
        assert.deepEqual(yield* limitedUntil, one, "guessed over a named one");

        assert.equal(
          yield* deviceLoginLimitedUntil(owner, id, CONVERSATION_RUNTIME.CODEX),
          undefined,
          "another harness's login",
        );
      }),
  );

  it.effect("is gone once it resets", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const owner = randomUUID();
      const id = randomUUID();
      const resetsAt = inHours(1);
      yield* recordDeviceLoginLimit(owner, id, CLAUDE, { resetsAt, named: true });

      const [key] = yield* use((client) => client.keys(`*${id}*`));
      assert.ok(key !== undefined);
      const left = yield* use((client) => client.pttl(key));
      assert.ok(left > HOUR_MS - 60_000 && left <= HOUR_MS, `${left} ms left`);

      yield* use((client) => client.pexpireat(key, 1));
      assert.equal(yield* deviceLoginLimitedUntil(owner, id, CLAUDE), undefined);
    }),
  );

  it.effect("another account neither marks nor reads an account's machine", () =>
    Effect.gen(function* () {
      const [owner, other, id] = [randomUUID(), randomUUID(), randomUUID()];
      const resetsAt = inHours(1);

      yield* recordDeviceLoginLimit(other, id, CLAUDE, { resetsAt, named: true });
      assert.equal(yield* deviceLoginLimitedUntil(owner, id, CLAUDE), undefined, "marked");

      const machine = randomUUID();
      yield* recordDeviceLoginLimit(owner, machine, CLAUDE, { resetsAt, named: true });
      assert.equal(yield* deviceLoginLimitedUntil(other, machine, CLAUDE), undefined, "read");
    }),
  );
});
