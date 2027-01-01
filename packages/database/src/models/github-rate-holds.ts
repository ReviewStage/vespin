import { Effect } from "effect";
import { Redis, type RedisFailure } from "../core/redis.js";

type HoldEffect<A> = Effect.Effect<A, RedisFailure, Redis>;

export interface GitHubRateHold {
  readonly heldUntil: Date;
  readonly strikes: number;
}

const keyOf = (identity: string) => `github-rate-hold:${identity}`;

const HOLD_SCRIPT = `
local now = tonumber(ARGV[1])
local held = redis.call("HMGET", KEYS[1], "heldUntil", "strikes")
local heldUntil = tonumber(held[1] or 0)
local strikes = tonumber(held[2] or 0)
if heldUntil <= now then strikes = strikes + 1 end
local wait = tonumber(ARGV[2 + math.min(strikes, #ARGV - 2)])
heldUntil = math.max(heldUntil, now + wait)
redis.call("HSET", KEYS[1], "heldUntil", heldUntil, "strikes", strikes)
redis.call("PEXPIREAT", KEYS[1], heldUntil + tonumber(ARGV[2]))
return {heldUntil, strikes}
`;

const LIFT_SCRIPT = `
local heldUntil = redis.call("HGET", KEYS[1], "heldUntil")
if heldUntil and tonumber(heldUntil) <= tonumber(ARGV[1]) then redis.call("DEL", KEYS[1]) end
`;

export function readGitHubRateHold(identity: string): HoldEffect<GitHubRateHold | undefined> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) => client.hgetall<{ heldUntil: number; strikes: number }>(keyOf(identity))),
      (held) =>
        held === null ? undefined : { heldUntil: new Date(held.heldUntil), strikes: held.strikes },
    ),
  );
}

export function holdGitHubIdentity(
  identity: string,
  now: Date,
  waits: readonly [number, ...number[]],
  forgottenBefore: Date,
): HoldEffect<GitHubRateHold> {
  const rememberedFor = now.getTime() - forgottenBefore.getTime();

  return Effect.flatMap(Redis, ({ use }) =>
    Effect.map(
      use((client) =>
        client
          .createScript<[heldUntil: number, strikes: number]>(HOLD_SCRIPT)
          .exec([keyOf(identity)], [now.getTime(), rememberedFor, ...waits].map(String)),
      ),
      ([heldUntil, strikes]) => ({ heldUntil: new Date(heldUntil), strikes }),
    ),
  );
}

export function liftGitHubRateHold(identity: string, now: Date): HoldEffect<void> {
  return Effect.flatMap(Redis, ({ use }) =>
    Effect.asVoid(
      use((client) =>
        client.createScript(LIFT_SCRIPT).exec([keyOf(identity)], [String(now.getTime())]),
      ),
    ),
  );
}
