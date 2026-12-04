// waited-turn-due-check.ts -- the due check that resumes a turn held for a usage limit at its reset.
import {
  overdueWaitedTurns,
  releaseWaitedTurn,
  waitedTurnOf,
} from "@repo/database/models/turn-state";
import { Clock, Effect, Option } from "effect";
import { TURN_STATUS } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { handWaitedTurnsOn } from "./steer.js";

/**
 * A held turn's timer, armed at its waits_until as the hold is written. A
 * reset credit (handWaitedTurnsOn) or the minute sweep may hand the turn on
 * first: both clear waits_until, so the read finds nothing and the check
 * settles. A running turn is relaunched through its harness, so a context
 * without the native sessions leaves it held for the sweep rather than
 * clearing a wait it cannot hand on.
 */
const resumedAtReset = (turnId: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const waited = yield* waitedTurnOf(turnId);

    if (Option.isNone(waited)) return DUE_CHECK_SETTLED;
    const until = waited.value.waitsUntil.getTime();

    if (until > now) return dueCheckMoved(until);

    if (
      waited.value.status === TURN_STATUS.RUNNING &&
      Option.isNone(yield* Effect.serviceOption(NativeAgentSessions))
    ) {
      yield* Effect.logWarning("a waited turn's timer has no harness to relaunch it on");

      return DUE_CHECK_SETTLED;
    }

    const released = yield* releaseWaitedTurn(turnId, new Date(now));

    if (Option.isNone(released)) return DUE_CHECK_SETTLED;
    yield* handWaitedTurnsOn([released.value]);

    return DUE_CHECK_ACTED;
  });

export const WAITED_TURN_DUE_CHECK: DueCheckHandler = {
  handle: (turnId) => resumedAtReset(turnId),
  overdue: (now, graceMs, limit) =>
    Effect.map(overdueWaitedTurns(new Date(now - graceMs), limit), (rows) =>
      rows.map((row) => ({ id: row.turnId, dueAt: row.waitsUntil.getTime() })),
    ),
};
