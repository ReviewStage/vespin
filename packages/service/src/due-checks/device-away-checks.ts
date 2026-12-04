/**
 * device-away-checks.ts -- the away timers that stamp a host, or a machine's command listener, away once it goes quiet.
 */

import type { StoreFailure } from "@repo/database/core/query";
import {
  awayDueAt,
  commandsAwayDue,
  commandsOverdueAway,
  hostAwayDue,
  hostsOverdueAway,
  MACHINE_LISTENER_FRESH_MS,
  markCommandsAwayDevice,
  markHostAway,
} from "@repo/database/models/device-store";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { Clock, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
  type DueCheckHandler,
  type DueCheckServices,
  dueCheckMoved,
} from "./due-check-handler.js";

interface AwayReads {
  readonly freshMs: number;
  readonly seen: (id: string) => Effect.Effect<Option.Option<Date>, StoreFailure, DueCheckServices>;
  readonly markAway: (
    id: string,
    now: number,
    freshMs: number,
  ) => Effect.Effect<boolean, StoreFailure, DueCheckServices>;
  readonly overdue: (
    staleBefore: number,
    limit: number,
  ) => Effect.Effect<
    readonly { readonly id: string; readonly seenAt: Date }[],
    StoreFailure,
    DueCheckServices
  >;
}

// Answers settled for a device gone or away, moved for one seen since the due time, and nothing for one due now.
const movedPast = (reads: AwayReads, id: string, now: number) =>
  Effect.map(reads.seen(id), (seen): DueCheckAnswer | undefined => {
    if (Option.isNone(seen)) return DUE_CHECK_SETTLED;
    const dueAt = awayDueAt(seen.value.getTime(), reads.freshMs);

    return dueAt > now ? dueCheckMoved(dueAt) : undefined;
  });

/**
 * Builds an away timer over one presence column. A timer that finds a newer beat re-arms once for
 * it, so a device still online costs about one message a fresh window rather than one a beat;
 * one that finds the beats stopped stamps the device away through the sweep's compare-and-set.
 */
function awayCheck(reads: AwayReads): DueCheckHandler {
  return {
    handle: (id) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const moved = yield* movedPast(reads, id, now);

        if (moved !== undefined) return moved;

        if (yield* reads.markAway(id, now, reads.freshMs)) return DUE_CHECK_ACTED;

        // Note that a beat landing between the read and the stamp fails the stamp, and arms nothing itself, so the chain goes on from it.
        return (yield* movedPast(reads, id, now)) ?? DUE_CHECK_SETTLED;
      }),
    overdue: (now, graceMs, limit) =>
      Effect.map(reads.overdue(now - reads.freshMs - graceMs, limit), (rows) =>
        rows.map((row) => ({ id: row.id, dueAt: awayDueAt(row.seenAt.getTime(), reads.freshMs) })),
      ),
  };
}

export const HOST_AWAY_CHECK: DueCheckHandler = awayCheck({
  freshMs: MAC_PRESENCE.FRESH_MS,
  seen: hostAwayDue,
  markAway: markHostAway,
  overdue: hostsOverdueAway,
});

export const COMMANDS_AWAY_CHECK: DueCheckHandler = awayCheck({
  freshMs: MACHINE_LISTENER_FRESH_MS,
  seen: commandsAwayDue,
  markAway: markCommandsAwayDevice,
  overdue: commandsOverdueAway,
});
