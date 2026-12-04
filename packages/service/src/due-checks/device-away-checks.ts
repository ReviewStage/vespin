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

/**
 * Builds an away timer over one presence column. A timer that finds a newer beat re-arms once for
 * it, so a device still online costs about one message a fresh window rather than one a beat;
 * one that finds the beats stopped stamps the device away through the sweep's compare-and-set.
 */
function awayCheck(reads: AwayReads): DueCheckHandler {
  return {
    handle: (id) =>
      Effect.gen(function* () {
        const seen = yield* reads.seen(id);

        if (Option.isNone(seen)) return DUE_CHECK_SETTLED;
        const now = yield* Clock.currentTimeMillis;
        const dueAt = awayDueAt(seen.value.getTime(), reads.freshMs);

        if (dueAt > now) return dueCheckMoved(dueAt);

        return (yield* reads.markAway(id, now, reads.freshMs))
          ? DUE_CHECK_ACTED
          : DUE_CHECK_SETTLED;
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
