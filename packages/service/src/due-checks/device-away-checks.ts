import {
  awayDueAt,
  commandDevicesGoneQuiet,
  hostAwayDue,
  hostsOverdueAway,
  markCommandsAwayDevice,
  markHostAway,
} from "@repo/database/models/device-store";
import { devicesHeard, MACHINE_LISTENER_FRESH_MS } from "@repo/database/models/machine-listeners";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { Clock, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
  type DueCheckHandler,
  dueCheckMoved,
} from "./due-check-handler.js";

const hostMovedPast = (id: string, now: number) =>
  Effect.map(hostAwayDue(id), (seen): DueCheckAnswer | undefined => {
    if (Option.isNone(seen)) return DUE_CHECK_SETTLED;
    const dueAt = awayDueAt(seen.value.getTime(), MAC_PRESENCE.FRESH_MS);

    return dueAt > now ? dueCheckMoved(dueAt) : undefined;
  });

export const HOST_AWAY_CHECK: DueCheckHandler = {
  handle: (id) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const moved = yield* hostMovedPast(id, now);

      if (moved !== undefined) return moved;

      if (yield* markHostAway(id, now, MAC_PRESENCE.FRESH_MS)) return DUE_CHECK_ACTED;

      return (yield* hostMovedPast(id, now)) ?? DUE_CHECK_SETTLED;
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(hostsOverdueAway(now - MAC_PRESENCE.FRESH_MS - graceMs, limit), (rows) =>
      rows.map((row) => ({
        id: row.id,
        dueAt: awayDueAt(row.seenAt.getTime(), MAC_PRESENCE.FRESH_MS),
      })),
    ),
};

export const COMMANDS_AWAY_CHECK: DueCheckHandler = {
  handle: (id) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const heard = (yield* devicesHeard([id])).get(id);
      const dueAt = heard === undefined ? now : awayDueAt(heard.seenAt, MACHINE_LISTENER_FRESH_MS);

      if (dueAt > now) return dueCheckMoved(dueAt);

      return (yield* markCommandsAwayDevice(id, now)) ? DUE_CHECK_ACTED : DUE_CHECK_SETTLED;
    }),
  overdue: (now, _graceMs, limit) =>
    Effect.map(commandDevicesGoneQuiet(limit), (ids) => ids.map((id) => ({ id, dueAt: now }))),
};
