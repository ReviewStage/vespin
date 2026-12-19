import type { DatabaseServices } from "@repo/database/core/query";
import { accountExperimentOn } from "@repo/database/models/account-store";
import { readAccountTimeZone } from "@repo/database/models/account-time-zone";
import {
  type RoundState,
  type RoundStateChange,
  readRoundState,
  writeRoundState,
} from "@repo/database/models/chief-of-staff-rounds";
import {
  nextRoundAt,
  ROUNDS_MODE,
  type RoundsMode,
  roundsDayOf,
  roundsPausedUntilTomorrow,
} from "@repo/features/chief-of-staff-rounds";
import type {
  ChiefOfStaffRoundsAnswer,
  ChiefOfStaffRoundsPutRequest,
} from "@repo/features/chief-of-staff-rounds-wire";
import { EXPERIMENT } from "@repo/settings";
import { Clock, Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

const ROUNDS_FALLBACK_ZONE = "UTC";

function roundsAnswerOf(state: Option.Option<RoundState>, now: number): ChiefOfStaffRoundsAnswer {
  if (Option.isNone(state)) return { mode: ROUNDS_MODE.DYNAMIC };
  const { mode, nextRoundAt: next, pausedUntil } = state.value;

  return {
    mode,
    nextRoundAt: mode === ROUNDS_MODE.OFF || next === null ? null : next.getTime(),
    pausedUntil:
      pausedUntil === null || pausedUntil.getTime() <= now ? null : pausedUntil.getTime(),
  };
}

export const readRoundsSetting = Effect.fn("web/readRoundsSetting")(function* (
  userId: string,
  agentId: string,
): Effect.fn.Return<ChiefOfStaffRoundsAnswer, HostedRefusal, DatabaseServices> {
  const now = yield* Clock.currentTimeMillis;

  return roundsAnswerOf(yield* hostedStoreOrUnavailable(readRoundState(userId, agentId)), now);
});

interface RoundsRebook {
  readonly now: number;
  readonly timeZone: string;
  readonly mode: RoundsMode;
  readonly pausedUntil: number | undefined;
  readonly standing: Option.Option<RoundState>;
}

function rebookedRound({ now, timeZone, mode, pausedUntil, standing }: RoundsRebook) {
  const sameDay = Option.exists(
    standing,
    (state) => state.roundsDay === roundsDayOf(now, timeZone),
  );

  const next = nextRoundAt({
    now,
    timeZone,
    mode,
    pausedUntil,
    quietStreak: Option.match(standing, { onNone: () => 0, onSome: (state) => state.quietStreak }),
    roundsToday: sameDay
      ? Option.match(standing, { onNone: () => 0, onSome: (state) => state.roundsToday })
      : 0,
    moving: false,
  });

  return Option.match(next, { onNone: () => null, onSome: (at) => new Date(at) });
}

export const putRoundsSetting = Effect.fn("web/putRoundsSetting")(function* (
  userId: string,
  request: ChiefOfStaffRoundsPutRequest,
): Effect.fn.Return<ChiefOfStaffRoundsAnswer, HostedRefusal, DatabaseServices> {
  if (
    !(yield* hostedStoreOrUnavailable(
      accountExperimentOn(userId, EXPERIMENT.CHIEF_OF_STAFF_ROUNDS),
    ))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const now = yield* Clock.currentTimeMillis;
  const standing = yield* hostedStoreOrUnavailable(readRoundState(userId, request.agentId));

  const timeZone = Option.getOrElse(
    yield* hostedStoreOrUnavailable(readAccountTimeZone(userId)),
    () => ROUNDS_FALLBACK_ZONE,
  );

  const mode =
    request.mode ??
    Option.match(standing, { onNone: () => ROUNDS_MODE.DYNAMIC, onSome: (state) => state.mode });

  const standingPause = Option.flatMap(standing, (state) =>
    Option.fromNullishOr(state.pausedUntil),
  );

  const pausedUntil =
    request.paused === undefined
      ? Option.getOrNull(standingPause)
      : request.paused
        ? new Date(roundsPausedUntilTomorrow(now, timeZone))
        : null;

  const change: RoundStateChange = {
    mode,
    pausedUntil,
    nextRoundAt: rebookedRound({
      now,
      timeZone,
      mode,
      pausedUntil: pausedUntil?.getTime(),
      standing,
    }),
  };

  const written = yield* hostedStoreOrUnavailable(writeRoundState(userId, request.agentId, change));

  if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return roundsAnswerOf(written, now);
});
