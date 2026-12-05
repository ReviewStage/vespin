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

const movedPast = (reads: AwayReads, id: string, now: number) =>
  Effect.map(reads.seen(id), (seen): DueCheckAnswer | undefined => {
    if (Option.isNone(seen)) return DUE_CHECK_SETTLED;
    const dueAt = awayDueAt(seen.value.getTime(), reads.freshMs);

    return dueAt > now ? dueCheckMoved(dueAt) : undefined;
  });

function awayCheck(reads: AwayReads): DueCheckHandler {
  return {
    handle: (id) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const moved = yield* movedPast(reads, id, now);

        if (moved !== undefined) return moved;

        if (yield* reads.markAway(id, now, reads.freshMs)) return DUE_CHECK_ACTED;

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
