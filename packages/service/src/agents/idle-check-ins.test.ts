import { expect, it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { listAutomations } from "@repo/database/models/automation-store";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { stampPresence } from "@repo/database/models/presence-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AUTOMATION_PAUSED_REASON } from "@repo/features/automation-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";
import {
  IDLE_CHECK_IN,
  idleCheckInSkipped,
  idleCheckInsResumed,
  memberMessaged,
} from "./idle-check-ins.js";

const services = Layer.mergeAll(
  getTestDB(),
  noNetwork,
  memorySandbox().layer,
  LOCAL_AGENT_ENVIRONMENT,
);

const memberWithCheckIn = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  yield* writeAccountPreferences(userId, { setupFinished: true });
  yield* writeAccountTimeZone(userId, "America/New_York");
  yield* chiefOfStaffEnsured({ userId, workspaceId });
  const [checkIn] = yield* listAutomations(userId, { organizationId: workspaceId });

  if (checkIn?.targetAgentId == null) return yield* Effect.die("no check-in was made");

  return { userId, workspaceId, checkInId: checkIn.id, chiefId: checkIn.targetAgentId };
});

type Member = Effect.Success<typeof memberWithCheckIn>;

const checkInOf = (member: Member) =>
  Effect.map(listAutomations(member.userId, { organizationId: member.workspaceId }), (all) =>
    all.find((each) => each.id === member.checkInId),
  );

const welcomesOf = (member: Member) =>
  Effect.map(queryManagerChat(member.userId, member.chiefId, { limit: 50 }), (lines) =>
    lines.filter((line) => line.text === IDLE_CHECK_IN.WELCOME_BACK),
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

        expect(yield* idleCheckInSkipped(returning.checkInId)).toBe(true);
        expect(yield* idleCheckInSkipped(away.checkInId)).toBe(true);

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

      expect(yield* idleCheckInSkipped(member.checkInId)).toBe(false);
      expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
    }),
  );

  it.effect(
    "skips each firing while its member stays away, and a firing after a return the resume missed turns it on and runs",
    () =>
      Effect.gen(function* () {
        const member = yield* memberWithCheckIn;

        yield* TestClock.adjust(Duration.days(8));
        expect(yield* idleCheckInSkipped(member.checkInId)).toBe(true);

        yield* TestClock.adjust(Duration.days(1));
        expect(yield* idleCheckInSkipped(member.checkInId)).toBe(true);

        yield* stampPresence(member.userId);

        expect(yield* idleCheckInSkipped(member.checkInId)).toBe(false);
        expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
        expect(yield* welcomesOf(member)).toHaveLength(1);
      }),
  );

  it.effect("resumes on a message when its member comes back from their phone", () =>
    Effect.gen(function* () {
      const member = yield* memberWithCheckIn;

      yield* TestClock.adjust(Duration.days(8));
      expect(yield* idleCheckInSkipped(member.checkInId)).toBe(true);

      yield* memberMessaged(member.userId);

      expect(yield* checkInOf(member)).toMatchObject({ enabled: true, pausedFor: null });
      expect(yield* welcomesOf(member)).toHaveLength(1);
    }),
  );
});
