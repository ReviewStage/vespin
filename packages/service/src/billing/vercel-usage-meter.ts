import { SANDBOX_LEASE_TTL } from "@repo/sandbox";
import {
  type SandboxSession,
  type SandboxSessionsService,
  SESSION_END,
} from "@repo/sandbox/vercel-usage";
import { Clock, Duration, Effect } from "effect";
import { pricedSession } from "./sandbox-session-price.js";
import type { SandboxUsageMeter, SandboxUsageRecord } from "./sandbox-usage-meter.js";
import { SANDBOX_USAGE_CHECK } from "./usage-queue-bounds.js";

function figuresAwaited(session: SandboxSession): boolean {
  return (
    session.ended === SESSION_END.STOPPED &&
    (session.activeCpuMs === undefined || session.networkTransfer === undefined)
  );
}

function stillOpen(session: SandboxSession, now: number): boolean {
  if (session.ended === undefined) return true;

  if (!figuresAwaited(session)) return false;
  const stoppedAt = session.stoppedAt ?? session.createdAt;

  return now - stoppedAt < Duration.toMillis(SANDBOX_USAGE_CHECK.FIGURES_AWAITED_LONGEST);
}

const recordsOf = Effect.fnUntraced(function* (
  sandboxName: string,
  ended: readonly SandboxSession[],
) {
  const records: SandboxUsageRecord[] = [];
  const unpricedRegions: string[] = [];

  for (const session of ended) {
    const priced = pricedSession(session);

    if (priced === undefined) {
      unpricedRegions.push(session.region);
    } else {
      const { billedMinutes, ...figures } = priced.figures;
      records.push({
        sourceId: session.id,
        sandboxName,
        occurredAt: new Date(session.stoppedAt ?? session.createdAt),
        billedMinutes,
        amountMicroUsd: priced.amountMicroUsd,
        figures,
      });
    }
  }

  if (unpricedRegions.length > 0) {
    yield* Effect.logWarning(
      `sandbox sessions in a region with no rate passed by: ${unpricedRegions.length}, in ${[...new Set(unpricedRegions)].join(", ")}`,
    );
  }

  return records;
});

export function vercelUsageMeter(sessions: SandboxSessionsService): SandboxUsageMeter {
  return {
    firstCheckDelay: Effect.succeed(
      Duration.sum(SANDBOX_LEASE_TTL, SANDBOX_USAGE_CHECK.STOP_MARGIN),
    ),
    check: Effect.fnUntraced(function* (sandboxName) {
      const listed = yield* sessions.sessionsOf(sandboxName);
      const now = yield* Clock.currentTimeMillis;

      const records = yield* recordsOf(
        sandboxName,
        listed.filter((session) => session.ended !== undefined && !figuresAwaited(session)),
      );

      const open = listed.filter((session) => stillOpen(session, now));
      const givenUp = listed.filter(figuresAwaited).length - open.filter(figuresAwaited).length;

      if (givenUp > 0) {
        yield* Effect.logWarning(
          `sandbox sessions whose figures never came given up, uncharged: ${givenUp}`,
        );
      }

      return open.length > 0
        ? { records, nextCheckIn: SANDBOX_USAGE_CHECK.CHECK_AGAIN }
        : { records };
    }),
    beforeDelete: (sandboxName) =>
      Effect.flatMap(sessions.endedBeforeDelete(sandboxName), (ended) =>
        recordsOf(sandboxName, ended),
      ),
  };
}
