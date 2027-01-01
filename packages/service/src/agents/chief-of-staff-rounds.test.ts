import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readRoundState, writeRoundState } from "@repo/database/models/chief-of-staff-rounds";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { stampMessaged, stampPresence } from "@repo/database/models/presence-store";
import { storeWriter } from "@repo/database/models/writer";
import { getTestDB, openAccount, openChiefOfStaff, openWorkspace } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { ROUNDS_MODE } from "@repo/features/chief-of-staff-rounds";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { posthogConfigured, posthogServing } from "../testing/posthog-flags.js";
import {
  chiefOfStaffRoundRebooked,
  chiefOfStaffRoundsMemberMessaged,
  ROUNDS_WELCOME_BACK,
} from "./chief-of-staff-round-clock.js";
import {
  ChiefOfStaffRoundSteer,
  chiefOfStaffRoundDueCheck,
  ROUND_PROMPT,
} from "./chief-of-staff-rounds.js";
import { canceledTurn } from "./coder-host/stop.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { SESSION_CANCEL_OUTCOME } from "./sessions/agent-sessions.js";

const services = Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer, posthogConfigured);

const roundsTurned = posthogServing(FEATURE_FLAG.CHIEF_OF_STAFF_ROUNDS);

const MONDAY_SEVEN_AM_NEW_YORK = Date.parse("2026-12-14T12:00:00Z");

const at = (iso: string) => Date.parse(iso);

interface Steered {
  readonly at: number;
  readonly text: string;
}

const memberWithRounds = (on = true) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const workspaceId = yield* openWorkspace(userId);
    yield* writeAccountTimeZone(yield* memberDb(userId), "America/New_York");
    roundsTurned(userId, on);

    const chief = yield* openChiefOfStaff(userId, workspaceId);
    yield* stampPresence(userId);
    yield* chiefOfStaffRoundsMemberMessaged(userId);

    return { userId, chief };
  });

type Member = Effect.Success<ReturnType<typeof memberWithRounds>>;

const bookedOf = (member: Member) =>
  Effect.map(readRoundState(member.userId, member.chief.id), (round) =>
    Option.getOrUndefined(Option.map(round, (state) => state.nextRoundAt?.toISOString() ?? null)),
  );

const roundDelivered = (member: Member) =>
  Effect.gen(function* () {
    const round = yield* readRoundState(member.userId, member.chief.id);
    const dueAt = Option.getOrThrow(round).nextRoundAt?.getTime();

    if (dueAt === undefined) return yield* Effect.die("no round is booked");
    yield* TestClock.setTime(dueAt);
    yield* chiefOfStaffRoundDueCheck.handle(member.chief.id, dueAt);

    return yield* bookedOf(member);
  });

const withSteers = <A, E, R>(test: (steered: Steered[]) => Effect.Effect<A, E, R>) => {
  const steered: Steered[] = [];

  return Effect.andThen(TestClock.setTime(MONDAY_SEVEN_AM_NEW_YORK), test(steered)).pipe(
    Effect.provideService(ChiefOfStaffRoundSteer, (_userId, _chief, line) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Effect.sync(() => void steered.push({ at: now, text: line.text })),
      ),
    ),
  );
};

it.each(Object.entries(ROUND_PROMPT))(
  "the %s prompt has the Chief of Staff groom open asks through the managers that own them",
  (_name, prompt) => {
    const grooming = prompt.split("\n").filter((line) => line.startsWith("Groom their open asks"));

    expect(grooming).toHaveLength(1);
    expect(grooming[0]).toContain(`\`${AGENT_TOOL.MESSAGE_AGENT}\``);
    expect(grooming[0]).toContain(`\`${AGENT_TOOL.WITHDRAW_ASK}\``);
    expect(prompt.split("It's your round.")).toHaveLength(2);
  },
);

it.layer(services)("a Chief of Staff's rounds", (it) => {
  it.effect(
    "on a quiet day wake the model only for the morning round, back off after a quiet round, and wait for the next morning after two",
    () =>
      withSteers((steered) =>
        Effect.gen(function* () {
          const member = yield* memberWithRounds();

          expect(yield* bookedOf(member)).toBe("2026-12-14T13:00:00.000Z");

          expect([
            yield* roundDelivered(member),
            yield* roundDelivered(member),
            yield* roundDelivered(member),
          ]).toEqual([
            "2026-12-14T16:30:00.000Z",
            "2026-12-14T20:00:00.000Z",
            "2026-12-15T13:00:00.000Z",
          ]);
          expect(steered).toEqual([{ at: at("2026-12-14T13:00:00Z"), text: ROUND_PROMPT.MORNING }]);
        }),
      ),
  );

  it.effect(
    "on a busy day wake the model every 105 minutes until the day ends, and stop at eight rounds a day",
    () =>
      withSteers((steered) =>
        Effect.gen(function* () {
          const member = yield* memberWithRounds();
          const booked: (string | null | undefined)[] = [];

          for (let round = 0; round < 7; round++) {
            yield* TestClock.adjust(Duration.minutes(1));
            yield* stampMessaged(member.userId);
            booked.push(yield* roundDelivered(member));
          }

          expect(booked).toEqual([
            "2026-12-14T14:45:00.000Z",
            "2026-12-14T16:30:00.000Z",
            "2026-12-14T18:15:00.000Z",
            "2026-12-14T20:00:00.000Z",
            "2026-12-14T21:45:00.000Z",
            "2026-12-14T23:30:00.000Z",
            "2026-12-15T13:00:00.000Z",
          ]);
          expect(steered.map((each) => each.text)).toEqual([
            ROUND_PROMPT.MORNING,
            ...Array.from({ length: 6 }, () => ROUND_PROMPT.ROUND),
          ]);

          yield* TestClock.setTime(at("2026-12-15T15:00:00Z"));
          const capped = yield* memberWithRounds();
          yield* writeRoundState(capped.userId, capped.chief.id, {
            nextRoundAt: new Date(at("2026-12-15T16:00:00Z")),
            roundsToday: 7,
            roundsDay: "2026-12-15",
          });
          yield* TestClock.adjust(Duration.minutes(1));
          yield* stampMessaged(capped.userId);

          expect(yield* roundDelivered(capped)).toBe("2026-12-16T13:00:00.000Z");
        }),
      ),
  );

  it.effect("pull the next round in when the member writes after a quiet round", () =>
    withSteers(() =>
      Effect.gen(function* () {
        const member = yield* memberWithRounds();
        yield* roundDelivered(member);
        yield* roundDelivered(member);
        yield* TestClock.setTime(at("2026-12-14T17:00:00Z"));
        yield* chiefOfStaffRoundsMemberMessaged(member.userId);

        expect(
          Option.map(yield* readRoundState(member.userId, member.chief.id), (round) => ({
            next: round.nextRoundAt?.toISOString(),
            quietStreak: round.quietStreak,
          })),
        ).toEqual(Option.some({ next: "2026-12-14T18:45:00.000Z", quietStreak: 0 }));
      }),
    ),
  );

  it.effect("keep their booking through a Stop on the Chief of Staff, and run it", () =>
    withSteers((steered) =>
      Effect.gen(function* () {
        const member = yield* memberWithRounds();

        const sessions = {
          cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED } as const),
        };

        yield* canceledTurn(
          Effect.succeed(sessions),
          storeWriter({ tools: CODER_TOOL_SET }),
          member.chief,
        );

        expect(yield* bookedOf(member)).toBe("2026-12-14T13:00:00.000Z");
        yield* roundDelivered(member);
        expect(steered.map((each) => each.text)).toEqual([ROUND_PROMPT.MORNING]);
      }),
    ),
  );

  it.effect("are brought back by the repair sweep when a round's time passed without it", () =>
    withSteers((steered) =>
      Effect.gen(function* () {
        const member = yield* memberWithRounds();
        const lost = at("2026-12-14T13:00:00Z");
        yield* TestClock.setTime(lost + Duration.toMillis(Duration.minutes(20)));

        const overdue = yield* chiefOfStaffRoundDueCheck.overdue(
          lost + Duration.toMillis(Duration.minutes(20)),
          Duration.toMillis(Duration.minutes(5)),
          100,
        );

        const found = overdue.filter((each) => each.id === member.chief.id);

        expect(found).toEqual([{ id: member.chief.id, dueAt: lost }]);
        yield* Effect.forEach(found, (each) =>
          chiefOfStaffRoundDueCheck.handle(each.id, each.dueAt),
        );

        expect(steered.map((each) => each.text)).toEqual([ROUND_PROMPT.MORNING]);
        expect(yield* bookedOf(member)).toBe("2026-12-14T16:50:00.000Z");
      }),
    ),
  );

  it.effect(
    "stop booking once the member has been away a week, and come back with one welcome-back line on their next message",
    () =>
      withSteers((steered) =>
        Effect.gen(function* () {
          const member = yield* memberWithRounds();
          yield* TestClock.setTime(at("2026-12-22T12:00:00Z"));
          yield* writeRoundState(member.userId, member.chief.id, {
            nextRoundAt: new Date(at("2026-12-22T13:00:00Z")),
          });

          expect(yield* roundDelivered(member)).toBeNull();
          expect(steered).toEqual([]);

          yield* TestClock.setTime(at("2026-12-22T15:00:00Z"));
          yield* stampMessaged(member.userId);
          yield* chiefOfStaffRoundsMemberMessaged(member.userId);
          yield* chiefOfStaffRoundsMemberMessaged(member.userId);

          const welcomes = yield* Effect.map(
            queryManagerChat(yield* memberDb(member.userId), member.chief.id, { limit: 50 }),
            (lines) => lines.filter((line) => line.text === ROUNDS_WELCOME_BACK),
          );

          expect(welcomes).toHaveLength(1);
          expect(yield* bookedOf(member)).toBe("2026-12-22T16:45:00.000Z");
        }),
      ),
  );

  it.effect("rebook on a setting change: mornings only, a pause, and off", () =>
    withSteers(() =>
      Effect.gen(function* () {
        const member = yield* memberWithRounds();
        yield* TestClock.setTime(at("2026-12-14T15:00:00Z"));

        const booked = (setting: Parameters<typeof chiefOfStaffRoundRebooked>[2]) =>
          Effect.map(chiefOfStaffRoundRebooked(member.userId, member.chief.id, setting), (round) =>
            Option.map(round, (state) => state.nextRoundAt?.toISOString() ?? null),
          );

        expect([
          yield* booked({ mode: ROUNDS_MODE.MORNINGS }),
          yield* booked({ mode: ROUNDS_MODE.DYNAMIC }),
          yield* booked({ pausedUntil: new Date(at("2026-12-16T05:00:00Z")) }),
          yield* booked({ pausedUntil: null }),
          yield* booked({ mode: ROUNDS_MODE.OFF }),
        ]).toEqual([
          Option.some("2026-12-15T13:00:00.000Z"),
          Option.some("2026-12-14T18:30:00.000Z"),
          Option.some("2026-12-16T13:00:00.000Z"),
          Option.some("2026-12-14T18:30:00.000Z"),
          Option.some(null),
        ]);
      }),
    ),
  );

  it.effect("book nothing and say nothing for a member whose experiment is off", () =>
    withSteers((steered) =>
      Effect.gen(function* () {
        const member = yield* memberWithRounds(false);
        yield* chiefOfStaffRoundsMemberMessaged(member.userId);

        expect(yield* readRoundState(member.userId, member.chief.id)).toEqual(Option.none());
        expect(steered).toEqual([]);
      }),
    ),
  );
});
