import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { accountExperimentOn } from "@repo/database/models/account-store";
import { readAccountTimeZone } from "@repo/database/models/account-time-zone";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { chiefsOfStaffServing } from "@repo/database/models/chief-of-staff";
import {
  type RoundState,
  type RoundStateChange,
  readRoundState,
  roundsOfMember,
  writeRoundState,
} from "@repo/database/models/chief-of-staff-rounds";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { nextRoundAt, ROUNDS_MODE, roundsDayOf } from "@repo/features/chief-of-staff-rounds";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { EXPERIMENT } from "@repo/settings";
import { Clock, Effect, Option } from "effect";
import { writeManagerSaid } from "./coder-host/manager-chat-row.js";

export const ROUNDS_WELCOME_BACK =
  "Welcome back! I paused my rounds while you were away. They're on again.";

const ROUNDS_FALLBACK_ZONE = "UTC";

type RoundsEffect<A = void> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const roundsOn = (userId: string): RoundsEffect<boolean> =>
  Effect.flatMap(memberDb(userId), (db) =>
    accountExperimentOn(db, EXPERIMENT.CHIEF_OF_STAFF_ROUNDS),
  );

export const roundsZoneOf = (userId: string): RoundsEffect<string> =>
  Effect.map(
    Effect.flatMap(memberDb(userId), readAccountTimeZone),
    Option.getOrElse(() => ROUNDS_FALLBACK_ZONE),
  );

export const isServingChief = (agent: Option.Option<Agent>): agent is Option.Some<Agent> =>
  Option.isSome(agent) &&
  agent.value.archivedAt === null &&
  agent.value.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;

export const roundsTodayOf = (round: RoundState, day: string): number =>
  round.roundsDay === day ? round.roundsToday : 0;

export interface RoundClockRead {
  readonly now: number;
  readonly timeZone: string;
  readonly quietStreak: number;
  readonly roundsToday: number;
  readonly moving: boolean;
}

export const bookedAfter = (
  round: Pick<RoundState, "mode" | "pausedUntil">,
  read: RoundClockRead,
): Date | null =>
  Option.getOrNull(
    Option.map(
      nextRoundAt({ ...read, mode: round.mode, pausedUntil: round.pausedUntil?.getTime() }),
      (due) => new Date(due),
    ),
  );

const armedOne = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (Option.isSome(yield* readRoundState(userId, agentId))) return;

  if (!isServingChief(yield* readAgent(userId, agentId))) return;

  yield* writeRoundState(userId, agentId, {
    nextRoundAt: bookedAfter(
      { mode: ROUNDS_MODE.DYNAMIC, pausedUntil: null },
      {
        now: yield* Clock.currentTimeMillis,
        timeZone: yield* roundsZoneOf(userId),
        quietStreak: 0,
        roundsToday: 0,
        moving: false,
      },
    ),
  });
});

const armedAll = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string) {
  if (!(yield* roundsOn(userId))) return;
  const chiefs = yield* chiefsOfStaffServing(userId);

  yield* Effect.forEach(chiefs.values(), (agentId) => armedOne(userId, agentId), {
    discard: true,
  });
});

const loggedAs = <E>(
  what: string,
  work: Effect.Effect<void, E, DatabaseServices>,
): Effect.Effect<void, never, DatabaseServices> =>
  catchAllButInterrupt(work, (cause) =>
    Effect.logWarning(`a Chief of Staff's rounds were not ${what}: ${causeKind(cause)}`),
  );

export function chiefOfStaffRoundArmed(
  userId: string,
  agentId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return loggedAs(
    "armed",
    Effect.flatMap(roundsOn(userId), (on) => (on ? armedOne(userId, agentId) : Effect.void)),
  );
}

export function chiefOfStaffRoundsArmed(
  userId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return loggedAs("armed", armedAll(userId));
}

export type RoundsSettingChange = Partial<Pick<RoundState, "mode" | "pausedUntil">>;

const rebooked = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  setting: RoundsSettingChange,
): Effect.fn.Return<Option.Option<RoundState>, StoreFailure, DatabaseServices> {
  if (!isServingChief(yield* readAgent(userId, agentId)) || !(yield* roundsOn(userId))) {
    return yield* writeRoundState(userId, agentId, setting);
  }

  const standing = yield* readRoundState(userId, agentId);
  const now = yield* Clock.currentTimeMillis;
  const timeZone = yield* roundsZoneOf(userId);

  const round = {
    mode:
      setting.mode ??
      Option.match(standing, { onNone: () => ROUNDS_MODE.DYNAMIC, onSome: (each) => each.mode }),
    pausedUntil:
      setting.pausedUntil === undefined
        ? Option.getOrNull(Option.flatMapNullishOr(standing, (each) => each.pausedUntil))
        : setting.pausedUntil,
  };

  const day = roundsDayOf(now, timeZone);

  return yield* writeRoundState(userId, agentId, {
    ...setting,
    nextRoundAt: bookedAfter(round, {
      now,
      timeZone,
      quietStreak: Option.match(standing, { onNone: () => 0, onSome: (each) => each.quietStreak }),
      roundsToday: Option.match(standing, {
        onNone: () => 0,
        onSome: (each) => roundsTodayOf(each, day),
      }),
      moving: false,
    }),
  });
});

export function chiefOfStaffRoundRebooked(
  userId: string,
  agentId: string,
  setting: RoundsSettingChange,
): Effect.Effect<Option.Option<RoundState>, StoreFailure, DatabaseServices> {
  return rebooked(userId, agentId, setting);
}

const MOVED_BY = {
  WORK: "work",
  TASK_STATUS: "task-status",
  MEMBER: "member",
} as const;

type MovedBy = (typeof MOVED_BY)[keyof typeof MOVED_BY];

const isIdleStopped = (round: RoundState): boolean =>
  round.nextRoundAt === null && round.mode !== ROUNDS_MODE.OFF;

const activeAgain = (round: RoundState, now: number, timeZone: string) =>
  bookedAfter(round, {
    now,
    timeZone,
    quietStreak: 0,
    roundsToday: roundsTodayOf(round, roundsDayOf(now, timeZone)),
    moving: true,
  });

function pulledIn(round: RoundState, now: number, timeZone: string, by: MovedBy): RoundStateChange {
  if (round.nextRoundAt === null) return {};
  const active = activeAgain(round, now, timeZone);

  return {
    ...(round.quietStreak === 0 ? undefined : { quietStreak: 0 }),
    ...(active !== null && active < round.nextRoundAt ? { nextRoundAt: active } : undefined),
    ...(by === MOVED_BY.TASK_STATUS ? { seenChangeAt: new Date(now) } : undefined),
  };
}

const welcomedBack = (chief: Agent, round: RoundState) =>
  catchAllButInterrupt(
    writeManagerSaid(chief, {
      clientKey: `rounds-resumed-${chief.id}-${round.lastRoundAt?.getTime() ?? 0}`,
      text: ROUNDS_WELCOME_BACK,
      attachments: [],
    }),
    (cause) =>
      Effect.logWarning(`a resumed round's welcome-back was not said: ${causeKind(cause)}`),
  );

const resumed = /* @__PURE__ */ Effect.fnUntraced(function* (
  round: RoundState,
  now: number,
  timeZone: string,
) {
  const chief = yield* readAgent(round.userId, round.agentId);

  if (!isServingChief(chief)) return;

  const back = yield* writeRoundState(round.userId, round.agentId, {
    quietStreak: 0,
    nextRoundAt: activeAgain(round, now, timeZone),
  });

  if (Option.exists(back, (written) => written.nextRoundAt !== null)) {
    yield* welcomedBack(chief.value, round);
  }
});

const moved = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, by: MovedBy) {
  const rounds = yield* roundsOfMember(userId);

  if (rounds.length === 0) {
    if (by === MOVED_BY.MEMBER) yield* armedAll(userId);

    return;
  }

  const standing = rounds.filter((round) => by === MOVED_BY.MEMBER || !isIdleStopped(round));

  if (standing.length === 0 || !(yield* roundsOn(userId))) return;
  const now = yield* Clock.currentTimeMillis;
  const timeZone = yield* roundsZoneOf(userId);

  yield* Effect.forEach(
    standing,
    (round) => {
      if (isIdleStopped(round)) return resumed(round, now, timeZone);
      const change = pulledIn(round, now, timeZone, by);

      return Object.keys(change).length === 0
        ? Effect.void
        : writeRoundState(userId, round.agentId, change);
    },
    { discard: true },
  );
});

export function chiefOfStaffRoundsMoved(
  userId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return loggedAs("pulled in", moved(userId, MOVED_BY.WORK));
}

export function chiefOfStaffRoundsTaskMoved(
  userId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return loggedAs("pulled in", moved(userId, MOVED_BY.TASK_STATUS));
}

export function chiefOfStaffRoundsMemberMessaged(
  userId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return loggedAs("pulled in", moved(userId, MOVED_BY.MEMBER));
}
