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

const resumedAtReset = (turnId: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const waited = yield* waitedTurnOf(turnId);

    if (Option.isNone(waited)) return DUE_CHECK_SETTLED;
    const until = waited.value.waitsUntil.getTime();

    if (until > now) return dueCheckMoved(until);

    const relaunches = Option.isSome(yield* Effect.serviceOption(NativeAgentSessions));

    const released = yield* releaseWaitedTurn(
      turnId,
      new Date(now),
      relaunches ? [TURN_STATUS.QUEUED, TURN_STATUS.RUNNING] : [TURN_STATUS.QUEUED],
    );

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
