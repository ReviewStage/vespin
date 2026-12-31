import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { listAutomations } from "@repo/database/models/automation-store";
import { chiefOfStaffOf } from "@repo/database/models/chief-of-staff";
import { readRoundState } from "@repo/database/models/chief-of-staff-rounds";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { stampPresence } from "@repo/database/models/presence-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AUTOMATION_PAUSED_REASON } from "@repo/features/automation-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { posthogConfigured, posthogServing } from "../testing/posthog-flags.js";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";
import { chiefOfStaffRoundsMemberMessaged } from "./chief-of-staff-round-clock.js";
import {
  ChiefOfStaffRoundSteer,
  chiefOfStaffRoundDueCheck,
  ROUND_PROMPT,
} from "./chief-of-staff-rounds.js";
import {
  checkInFiringSkipped,
  IDLE_CHECK_IN,
  idleCheckInsResumed,
  memberMessaged,
} from "./idle-check-ins.js";

const services = Layer.mergeAll(
  getTestDB(),
  noNetwork,
  memorySandbox().layer,
  LOCAL_AGENT_ENVIRONMENT,
  posthogConfigured,
);

const roundsFlagged = posthogServing(FEATURE_FLAG.CHIEF_OF_STAFF_ROUNDS);

const memberWithCheckIn = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* writeAccountPreferences(yield* memberDb(userId), { setupFinished: true });
  yield* writeAccountTimeZone(yield* memberDb(userId), "America/New_York");
  yield* chiefOfStaffEnsured({ userId, workspaceId });

  const [checkIn] = yield* listAutomations(yield* memberDb(userId), {
    organizationId: workspaceId,
  });

  if (checkIn?.targetAgentId == null) return yield* Effect.die("no check-in was made");

  return { userId, workspaceId, checkInId: checkIn.id, chiefId: checkIn.targetAgentId };
});

type Member = Effect.Success<typeof memberWithCheckIn>;

const checkInOf = (member: Member) =>
  Effect.map(
    Effect.flatMap(memberDb(member.userId), (db) =>
      listAutomations(db, { organizationId: member.workspaceId }),
    ),
    (all) => all.find((each) => each.id === member.checkInId),
  );

const welcomesOf = (member: Member) =>
  Effect.map(
    Effect.flatMap(memberDb(member.userId), (db) =>
      queryManagerChat(db, member.chiefId, { limit: 50 }),
    ),
    (lines) => lines.filter((line) => line.text === IDLE_CHECK_IN.WELCOME_BACK),
  );

it.layer(services)("a weekday check-in", (it) => {
  it.effect(
    "pauses once its member has been idle a week, and resumes with one welcome-back line on their return, leaving another idle member's paused",
    () =>
      Effect.gen(function* () {
        const returning = yield* memberWithCheckIn;
        const away = yield* memberWithCheckIn;
        yield* stampPresence(returning.userId);
        yield* stampPresence(away.userId);

        yield* TestClock.adjust(Duration.days(8));

        expect(yield* checkInFiringSkipped(returning.checkInId)).toBe(true);
        expect(yield* checkInFiringSkipped(away.checkInId)).toBe(true);

        expect(yield* checkInOf(returning)).toMatchObject({
          enabled: false,
          pausedFor: AUTOMATION_PAUSED_REASON.IDLE,
          nextRunAt: null,
        });

        yield* stampPresence(returning.userId);
        yield* idleCheckInsResumed(returning.userId);
        yield* idleCheckInsResumed(returning.userId);

        const resumed = yield* checkInOf(returning);
        expect(resumed).toMatchObject({ enabled: true, pausedFor: null });
        expect(resumed?.nextRunAt).not.toBeNull();
        expect(yield* welcomesOf(returning)).toHaveLength(1);

        expect(yield* checkInOf(away)).toMatchObject({
          enabled: false,
          pausedFor: AUTOMATION_PAUSED_REASON.IDLE,
        });
        expect(yield* welcomesOf(away)).toHaveLength(0);
      }),
  );

  it.effect("keeps running for a member who only messaged this week, as from their phone", () =>
    Effect.gen(function* () {
      const member = yield* memberWithCheckIn;
      yield* stampPresence(member.userId);

      yield* TestClock.adjust(Duration.days(5));
      yield* memberMessaged(member.userId);
      yield* TestClock.adjust(Duration.days(5));

      expect(yield* checkInFiringSkipped(member.checkInId)).toBe(false);
      expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
    }),
  );

  it.effect(
    "skips each firing while its member stays away, and a firing after a return the resume missed turns it on and runs",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWithCheckIn;

        yield* TestClock.adjust(Duration.days(8));
        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);

        yield* TestClock.adjust(Duration.days(1));
        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);

        yield* stampPresence(member.userId);

        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(false);
        expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
        expect(yield* welcomesOf(member)).toHaveLength(1);
      }),
  );

  it.effect("resumes on a message when its member comes back from their phone", () =>
    Effect.gen(function* () {
      const member = yield* memberWithCheckIn;

      yield* TestClock.adjust(Duration.days(8));
      expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);

      yield* memberMessaged(member.userId);

      expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
      expect(yield* welcomesOf(member)).toHaveLength(1);
    }),
  );
});

const MONDAY = {
  SEVEN_AM: Date.parse("2026-12-14T12:00:00Z"),
  EIGHT_AM: Date.parse("2026-12-14T13:00:00Z"),
  NINE_AM: Date.parse("2026-12-14T14:00:00Z"),
  NOON: Date.parse("2026-12-14T17:00:00Z"),
} as const;

const TUESDAY_NINE_AM = Date.parse("2026-12-15T14:00:00Z");

interface Steered {
  readonly at: number;
  readonly text: string;
}

const onMondayMorning = <A, E, R>(test: (steered: Steered[]) => Effect.Effect<A, E, R>) => {
  const steered: Steered[] = [];

  return Effect.andThen(TestClock.setTime(MONDAY.SEVEN_AM), test(steered)).pipe(
    Effect.provideService(ChiefOfStaffRoundSteer, (_userId, _chief, line) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Effect.sync(() => void steered.push({ at: now, text: line.text })),
      ),
    ),
  );
};

const roundsTurned = (userId: string, on: boolean) =>
  Effect.andThen(
    Effect.sync(() => roundsFlagged(userId, on)),
    chiefOfStaffRoundsMemberMessaged(userId),
  );

const bookedRoundOf = (member: Member) =>
  Effect.map(readRoundState(member.userId, member.chiefId), (round) =>
    Option.getOrUndefined(Option.map(round, (state) => state.nextRoundAt?.getTime() ?? null)),
  );

const roundDueAt = (member: Member, dueAt: number) =>
  Effect.andThen(TestClock.setTime(dueAt), chiefOfStaffRoundDueCheck.handle(member.chiefId, dueAt));

const nextCheckInOf = (member: Member) =>
  Effect.map(checkInOf(member), (checkIn) => checkIn?.nextRunAt?.getTime());

it.layer(services)("a weekday check-in beside a Chief of Staff's rounds", (it) => {
  it.effect(
    "leaves the weekday morning to the round alone once its member has rounds on, and keeps its next run moving",
    () =>
      onMondayMorning((steered) =>
        Effect.gen(function* () {
          const member = yield* memberWithCheckIn;
          yield* stampPresence(member.userId);
          yield* roundsTurned(member.userId, true);

          expect(yield* bookedRoundOf(member)).toBe(MONDAY.EIGHT_AM);
          yield* roundDueAt(member, MONDAY.EIGHT_AM);

          yield* TestClock.setTime(MONDAY.NINE_AM);
          expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);

          expect(steered).toEqual([{ at: MONDAY.EIGHT_AM, text: ROUND_PROMPT.MORNING }]);
          expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
          expect(yield* nextCheckInOf(member)).toBe(TUESDAY_NINE_AM);
        }),
      ),
  );

  it.effect("runs at 9:00 as before for a member with rounds off, with no round booked", () =>
    onMondayMorning((steered) =>
      Effect.gen(function* () {
        const member = yield* memberWithCheckIn;
        yield* stampPresence(member.userId);
        yield* roundsTurned(member.userId, false);

        yield* TestClock.setTime(MONDAY.NINE_AM);
        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(false);

        expect(yield* bookedRoundOf(member)).toBeUndefined();
        expect(steered).toEqual([]);
        expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
      }),
    ),
  );

  it.effect("comes back the next weekday when its member turns rounds off midweek", () =>
    onMondayMorning(() =>
      Effect.gen(function* () {
        const member = yield* memberWithCheckIn;
        yield* stampPresence(member.userId);
        yield* roundsTurned(member.userId, true);

        yield* TestClock.setTime(MONDAY.NINE_AM);
        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);

        yield* TestClock.setTime(MONDAY.NOON);
        yield* roundsTurned(member.userId, false);

        expect(yield* nextCheckInOf(member)).toBe(TUESDAY_NINE_AM);
        yield* TestClock.setTime(TUESDAY_NINE_AM);
        expect(yield* checkInFiringSkipped(member.checkInId)).toBe(false);
      }),
    ),
  );

  it.effect(
    "is still made beside the round for a new Chief of Staff whose member has rounds on, and runs once they turn rounds off",
    () =>
      onMondayMorning(() =>
        Effect.gen(function* () {
          const userId = yield* openAccount;
          const workspaceId = yield* openWorkspace(userId);
          yield* writeAccountPreferences(yield* memberDb(userId), { setupFinished: true });
          roundsFlagged(userId, true);
          yield* writeAccountTimeZone(yield* memberDb(userId), "America/New_York");

          yield* chiefOfStaffEnsured({ userId, workspaceId });

          yield* stampPresence(userId);
          const chiefId = Option.getOrThrow(yield* chiefOfStaffOf({ userId, workspaceId }));
          const round = Option.getOrThrow(yield* readRoundState(userId, chiefId));

          const [checkIn] = yield* listAutomations(yield* memberDb(userId), {
            organizationId: workspaceId,
          });

          if (checkIn === undefined) return yield* Effect.die("no check-in was made");
          expect(checkIn.targetAgentId).toBe(chiefId);
          expect(round.nextRoundAt?.getTime()).toBe(MONDAY.EIGHT_AM);

          yield* TestClock.setTime(MONDAY.NINE_AM);
          expect(yield* checkInFiringSkipped(checkIn.id)).toBe(true);

          yield* TestClock.setTime(MONDAY.NOON);
          yield* roundsTurned(userId, false);

          yield* TestClock.setTime(TUESDAY_NINE_AM);
          expect(yield* checkInFiringSkipped(checkIn.id)).toBe(false);
        }),
      ),
  );

  it.effect(
    "resumes from an idle pause without its own welcome-back once its member has rounds on",
    () =>
      onMondayMorning(() =>
        Effect.gen(function* () {
          const member = yield* memberWithCheckIn;

          yield* TestClock.adjust(Duration.days(8));
          expect(yield* checkInFiringSkipped(member.checkInId)).toBe(true);
          expect(yield* checkInOf(member)).toMatchObject({
            pausedFor: AUTOMATION_PAUSED_REASON.IDLE,
          });

          yield* roundsTurned(member.userId, true);
          yield* memberMessaged(member.userId);

          expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
          expect(yield* nextCheckInOf(member)).not.toBeUndefined();
          expect(yield* welcomesOf(member)).toHaveLength(0);
        }),
      ),
  );
});
