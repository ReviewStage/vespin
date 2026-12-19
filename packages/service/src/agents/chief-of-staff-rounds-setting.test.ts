import { expect, it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openWorkspace,
} from "@repo/database/testing";
import { ROUNDS_MODE } from "@repo/features/chief-of-staff-rounds";
import { EXPERIMENT } from "@repo/settings";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { putRoundsSetting, readRoundsSetting } from "./chief-of-staff-rounds-setting.js";

const FRIDAY_AFTERNOON = Date.parse("2026-12-18T20:00:00Z");

const MONDAY_MORNING = Date.parse("2026-12-21T13:00:00Z");

const roundsMember = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* writeAccountTimeZone(userId, "America/New_York");
  yield* writeAccountPreferences(userId, {
    experiments: { [EXPERIMENT.CHIEF_OF_STAFF_ROUNDS]: true },
  });
  const chief = yield* openChiefOfStaff(userId, workspaceId);

  return { userId, workspaceId, agentId: chief.id };
});

it.layer(getTestDB())("a member's Rounds setting", (it) => {
  it.effect(
    "pauses its Chief of Staff until the next weekday morning, and books no round once off",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(FRIDAY_AFTERNOON);
        const { userId, agentId } = yield* roundsMember;

        expect(yield* putRoundsSetting(userId, { agentId, paused: true })).toEqual({
          mode: ROUNDS_MODE.DYNAMIC,
          nextRoundAt: MONDAY_MORNING,
          pausedUntil: MONDAY_MORNING,
        });
        expect(yield* putRoundsSetting(userId, { agentId, mode: ROUNDS_MODE.OFF })).toEqual({
          mode: ROUNDS_MODE.OFF,
          nextRoundAt: null,
          pausedUntil: MONDAY_MORNING,
        });
        expect(
          yield* putRoundsSetting(userId, { agentId, mode: ROUNDS_MODE.MORNINGS, paused: false }),
        ).toEqual({ mode: ROUNDS_MODE.MORNINGS, nextRoundAt: MONDAY_MORNING, pausedUntil: null });
        expect((yield* readRoundsSetting(userId, agentId)).mode).toBe(ROUNDS_MODE.MORNINGS);
      }),
  );

  it.effect("is refused for another member's Chief of Staff, and for a member without rounds", () =>
    Effect.gen(function* () {
      const { workspaceId, agentId } = yield* roundsMember;
      const teammate = yield* openAccount;
      yield* joinWorkspace(workspaceId, teammate);

      expect(
        yield* Effect.flip(putRoundsSetting(teammate, { agentId, mode: ROUNDS_MODE.OFF })),
      ).toEqual(HOSTED_REFUSAL.NOT_PERMITTED);
      yield* writeAccountPreferences(teammate, {
        experiments: { [EXPERIMENT.CHIEF_OF_STAFF_ROUNDS]: true },
      });
      expect(
        yield* Effect.flip(putRoundsSetting(teammate, { agentId, mode: ROUNDS_MODE.OFF })),
      ).toEqual(HOSTED_REFUSAL.NOT_FOUND);
      expect(yield* readRoundsSetting(teammate, agentId)).toEqual({ mode: ROUNDS_MODE.DYNAMIC });
    }),
  );
});
