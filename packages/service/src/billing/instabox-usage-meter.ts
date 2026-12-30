import type { SandboxUnavailable } from "@repo/sandbox";
import type { InstaboxUsageService, InstaboxUsed } from "@repo/sandbox/instabox-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Clock, Duration, Effect } from "effect";
import { pricedHour } from "./instabox-hour-price.js";
import type { SandboxUsageMeter, SandboxUsageRecord } from "./sandbox-usage-meter.js";
import { SANDBOX_USAGE_CHECK } from "./usage-queue-bounds.js";

const HOUR_MS = Duration.toMillis(Duration.hours(1));

const UNCHARGED_LOOK_BACK_MS = Duration.toMillis(Duration.days(1));

function hourOf(instant: number): number {
  return Math.floor(instant / HOUR_MS) * HOUR_MS;
}

function untilHourSettled(now: number): Duration.Duration {
  return Duration.sum(
    Duration.millis(hourOf(now) + HOUR_MS - now),
    SANDBOX_USAGE_CHECK.STOP_MARGIN,
  );
}

function sourcePrefixOf(sandboxName: string): string {
  return `${SANDBOX_PROVIDER.INSTABOX}:${sandboxName}:`;
}

function hourRecord(sandboxName: string, hour: number, used: InstaboxUsed): SandboxUsageRecord {
  const occurredAt = new Date(hour);

  return {
    sourceId: `${sourcePrefixOf(sandboxName)}${occurredAt.toISOString()}`,
    sandboxName,
    occurredAt,
    ...pricedHour(used),
  };
}

export function instaboxUsageMeter(usage: InstaboxUsageService): SandboxUsageMeter {
  const usedBetween = (sandboxName: string, from: number, to: number) =>
    usage.usedIn(sandboxName, { from: new Date(from), to: new Date(to) });

  const closedHours = (
    sandboxName: string,
    from: number,
    to: number,
  ): Effect.Effect<readonly SandboxUsageRecord[], SandboxUnavailable> =>
    Effect.gen(function* () {
      if (from >= to) return [];
      const used = yield* usedBetween(sandboxName, from, to);

      if (used === undefined || used.runningSeconds === 0) return [];

      if (to - from === HOUR_MS) return [hourRecord(sandboxName, from, used)];
      const middle = hourOf((from + to) / 2);

      return [
        ...(yield* closedHours(sandboxName, from, middle)),
        ...(yield* closedHours(sandboxName, middle, to)),
      ];
    });

  return {
    firstCheckDelay: Effect.map(Clock.currentTimeMillis, untilHourSettled),
    sourcePrefix: sourcePrefixOf,
    check: Effect.fnUntraced(function* (sandboxName, lastOccurredAt) {
      const now = yield* Clock.currentTimeMillis;
      const openHour = hourOf(now);

      const from =
        lastOccurredAt === undefined
          ? openHour - UNCHARGED_LOOK_BACK_MS
          : lastOccurredAt.getTime() + HOUR_MS;

      const records = yield* closedHours(sandboxName, from, openHour);
      const current = yield* usedBetween(sandboxName, openHour, now);
      const stoodThisHour = current !== undefined && current.diskGibSeconds > 0;

      return stoodThisHour ? { records, nextCheckIn: untilHourSettled(now) } : { records };
    }),
    beforeDelete: () => Effect.succeed([]),
  };
}
