import type { DatabaseServices } from "@repo/database/core/query";
import { type RoundState, readRoundState } from "@repo/database/models/chief-of-staff-rounds";
import { ROUNDS_MODE, roundsPausedUntilTomorrow } from "@repo/features/chief-of-staff-rounds";
import type {
  ChiefOfStaffRoundsAnswer,
  ChiefOfStaffRoundsPutRequest,
} from "@repo/features/chief-of-staff-rounds-wire";
import { Clock, Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import {
  chiefOfStaffRoundRebooked,
  type RoundsSettingChange,
  roundsOn,
  roundsZoneOf,
} from "./chief-of-staff-round-clock.js";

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

function settingOf(
  { mode, paused }: ChiefOfStaffRoundsPutRequest,
  tomorrow: () => Date,
): RoundsSettingChange {
  if (paused === undefined) return mode === undefined ? {} : { mode };
  const pausedUntil = paused ? tomorrow() : null;

  return mode === undefined ? { pausedUntil } : { mode, pausedUntil };
}

export const putRoundsSetting = Effect.fn("web/putRoundsSetting")(function* (
  userId: string,
  request: ChiefOfStaffRoundsPutRequest,
): Effect.fn.Return<ChiefOfStaffRoundsAnswer, HostedRefusal, DatabaseServices> {
  if (!(yield* hostedStoreOrUnavailable(roundsOn(userId)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const now = yield* Clock.currentTimeMillis;
  const timeZone = yield* hostedStoreOrUnavailable(roundsZoneOf(userId));

  const setting = settingOf(request, () => new Date(roundsPausedUntilTomorrow(now, timeZone)));

  const written = yield* hostedStoreOrUnavailable(
    chiefOfStaffRoundRebooked(userId, request.agentId, setting),
  );

  if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return roundsAnswerOf(written, now);
});
