import type { DatabaseServices } from "@repo/database/core/query";
import { recordRateBrakeHit } from "@repo/database/models/rate-brake-store";
import { Clock, Effect } from "effect";
import { logStoreFailure } from "./store-failure.js";

export const RATE_BRAKE_BUCKET = {
  DEVICE_PAIRING_START: "device_pairing_start",
  EVENTS: "events",
  GITHUB_TOKEN_SAVE: "github_token_save",
  LINK_PREVIEW_READ: "link_preview_read",
  PROVIDER_KEY_DEVICE_POLL: "provider_key_device_poll",
  PROVIDER_KEY_SAVE: "provider_key_save",
  RUNNER_PICTURES: "runner_pictures",
  RUNNER_TOKEN: "runner_token",
  SANDBOX_GIT_CREDENTIAL: "sandbox_git_credential",
  SANDBOX_GIT_PROXY: "sandbox_git_proxy",
} as const;

type RateBrakeBucket = (typeof RATE_BRAKE_BUCKET)[keyof typeof RATE_BRAKE_BUCKET];

export interface RateBrakeConfig {
  readonly bucket: RateBrakeBucket;
  readonly windowMs: number;
  readonly maxRequestsPerWindow: number;
  readonly maxTrackedUsers: number;
}

export interface RateBrake {
  readonly check: (
    userId: string,
    weight?: number,
  ) => Effect.Effect<boolean, never, DatabaseServices>;
}

interface TrackedWindow {
  readonly windowStart: number;
  readonly count: number;
}

function evictOldest(
  tracked: Map<string, TrackedWindow>,
  config: RateBrakeConfig,
  now: number,
): void {
  for (const [key, entry] of tracked) {
    if (now - entry.windowStart >= config.windowMs) {
      tracked.delete(key);
    } else {
      break;
    }
  }

  while (tracked.size >= config.maxTrackedUsers && tracked.size > 0) {
    const oldest = tracked.keys().next();

    if (oldest.done) break;
    tracked.delete(oldest.value);
  }
}

function checkLocal(
  tracked: Map<string, TrackedWindow>,
  config: RateBrakeConfig,
  userId: string,
  weight: number,
  now: number,
): boolean {
  const normalizedWeight = Math.max(0, Math.ceil(weight));
  const held = tracked.get(userId);

  if (!held || now - held.windowStart >= config.windowMs) {
    if (held !== undefined) tracked.delete(userId);
    evictOldest(tracked, config, now);

    if (config.maxTrackedUsers > 0) {
      tracked.set(userId, { windowStart: now, count: normalizedWeight });
    }

    return normalizedWeight <= config.maxRequestsPerWindow;
  }

  const count = held.count + normalizedWeight;
  tracked.set(userId, { windowStart: held.windowStart, count });

  return count <= config.maxRequestsPerWindow;
}

function syncLocal(
  tracked: Map<string, TrackedWindow>,
  config: RateBrakeConfig,
  userId: string,
  windowStart: number,
  count: number,
  now: number,
): void {
  if (config.maxTrackedUsers <= 0) return;
  const held = tracked.get(userId);

  if (held !== undefined && held.windowStart === windowStart) {
    tracked.set(userId, { windowStart, count: Math.max(held.count, count) });

    return;
  }

  if (held !== undefined) tracked.delete(userId);
  evictOldest(tracked, config, now);
  tracked.set(userId, { windowStart, count });
}

export function createRateBrake(config: RateBrakeConfig): RateBrake {
  const fallback = new Map<string, TrackedWindow>();

  return {
    check: (userId, weight = 1) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;

        return yield* recordRateBrakeHit({
          bucket: config.bucket,
          subject: userId,
          windowMs: config.windowMs,
          maxRequestsPerWindow: config.maxRequestsPerWindow,
          weight,
          now: new Date(now),
        }).pipe(
          Effect.map((hit) => {
            syncLocal(fallback, config, userId, hit.windowStart.getTime(), hit.count, now);

            return hit.allowed;
          }),
          Effect.catch((failure) =>
            Effect.gen(function* () {
              yield* logStoreFailure(failure);

              return checkLocal(fallback, config, userId, weight, now);
            }),
          ),
        );
      }),
  };
}
