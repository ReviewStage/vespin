import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  advanceBookedRound,
  type RoundState,
  roundChangedSince,
  roundOfAgent,
  roundsDueBy,
} from "@repo/database/models/chief-of-staff-rounds";
import { memberActiveSince } from "@repo/database/models/presence-store";
import { APP_LINE, storeWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { isMorningRoundAt, ROUNDS_MODE, roundsDayOf } from "@repo/features/chief-of-staff-rounds";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Clock, Context, Duration, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  type DueCheckServices,
} from "../due-checks/due-check-handler.js";
import { CHECK_IN_IDLE_AFTER, CHECK_IN_LEARNING_LINES } from "./chief-of-staff-check-in.js";
import {
  bookedAfter,
  isServingChief,
  roundsOn,
  roundsTodayOf,
  roundsZoneOf,
} from "./chief-of-staff-round-clock.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import { steerAgent } from "./coder-host/steer.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";

const ROUND_LINES = [
  `It's your round. Look across the member's tasks, agents, open PRs and Inbox (\`${AGENT_TOOL.LIST_TASKS}\`, \`${AGENT_TOOL.LIST_AGENTS}\`, \`${AGENT_TOOL.LIST_OPEN_ASKS}\`), plus upcoming dates, deadlines, and replies they're waiting on, against what they've said they want.`,
  `Groom their open asks across managers. Look for any that events have overtaken (the task or PR moved on or was resolved), that wait on information or work still in progress under another manager, or that overlap an ask from another manager. Message the owning managers (\`${AGENT_TOOL.MESSAGE_AGENT}\`) to withdraw a stale or premature ask (\`${AGENT_TOOL.WITHDRAW_ASK}\`), hold it until what it depends on is ready, and agree on one manager to send one clean ask where several overlap.`,
  "Do the next useful thing yourself (nudge a stuck agent, relay a decision, start work that's now unblocked) or offer it as one short ask.",
  "Hold back while your last proactive offer is still unanswered; don't stack proactive messages.",
  "Don't repeat what's already in their Inbox and don't send play-by-play. Message them only for a plan, finished usable work, or something that went wrong.",
  "Whenever you message them, state what prompted it with a direct link.",
  "If nothing is worth their time, send nothing and end.",
] as const;

export const ROUND_PROMPT = {
  ROUND: ROUND_LINES.join("\n"),
  MORNING: [
    "It's your morning round, the first of the member's day.",
    ...ROUND_LINES,
    ...CHECK_IN_LEARNING_LINES,
  ].join("\n"),
} as const;

interface RoundLine {
  readonly text: string;
  readonly clientKey: string;
}

export type RoundSteer = (
  userId: string,
  chief: Agent,
  line: RoundLine,
) => Effect.Effect<void, never, DueCheckServices>;

const steeredRound: RoundSteer = (userId, chief, line) =>
  catchAllButInterrupt(
    Effect.gen(function* () {
      yield* steerAgent(
        yield* routedSessions(userId),
        storeWriter({ tools: CODER_TOOL_SET }),
        userId,
        chief,
        {
          text: line.text,
          clientKey: line.clientKey,
          ...APP_LINE,
        },
      );
    }),
    (cause) => Effect.logWarning(`a Chief of Staff's round was not delivered: ${causeKind(cause)}`),
  );

export const ChiefOfStaffRoundSteer = Context.Reference<RoundSteer>(
  "@repo/service/ChiefOfStaffRoundSteer",
  { defaultValue: () => steeredRound },
);

function roundKey(agentId: string, dueAt: number): string {
  return `chief-of-staff-round:${agentId}:${dueAt}`;
}

const memberIdle = (round: RoundState, chief: Agent, now: number) => {
  const activeSince = new Date(now - Duration.toMillis(CHECK_IN_IDLE_AFTER));

  return chief.createdAt > activeSince
    ? Effect.succeed(false)
    : Effect.flatMap(memberDb(round.userId), (db) =>
        Effect.map(memberActiveSince(db, activeSince), (active) => !active),
      );
};

const workMoved = (round: RoundState, chief: Agent) => {
  const since = round.lastRoundAt ?? chief.createdAt;

  return round.seenChangeAt !== null && round.seenChangeAt > since
    ? Effect.succeed(true)
    : roundChangedSince(round.userId, round.agentId, since);
};

const setAside = (round: RoundState, booked: Date, now: number, timeZone: string) =>
  advanceBookedRound(round.agentId, booked, {
    nextRoundAt: bookedAfter(
      {
        mode: round.mode === ROUNDS_MODE.OFF ? ROUNDS_MODE.OFF : ROUNDS_MODE.MORNINGS,
        pausedUntil: null,
      },
      { now, timeZone, quietStreak: 0, roundsToday: 0, moving: false },
    ),
  });

const roundRun = /* @__PURE__ */ Effect.fnUntraced(function* (agentId: string, dueAt: number) {
  const standing = yield* roundOfAgent(agentId);

  if (Option.isNone(standing) || standing.value.nextRoundAt?.getTime() !== dueAt) {
    return DUE_CHECK_SETTLED;
  }

  const round = standing.value;
  const booked = new Date(dueAt);
  const { userId } = round;
  const now = yield* Clock.currentTimeMillis;
  const timeZone = yield* roundsZoneOf(userId);
  const chief = yield* readAgent(userId, agentId);

  if (!isServingChief(chief) || !(yield* roundsOn(userId))) {
    yield* setAside(round, booked, now, timeZone);

    return DUE_CHECK_SETTLED;
  }

  if (yield* memberIdle(round, chief.value, now)) {
    yield* advanceBookedRound(agentId, booked, { nextRoundAt: null });

    return DUE_CHECK_SETTLED;
  }

  const day = roundsDayOf(now, timeZone);

  if (roundsDayOf(dueAt, timeZone) !== day) {
    yield* advanceBookedRound(agentId, booked, {
      nextRoundAt: bookedAfter(round, {
        now,
        timeZone,
        quietStreak: round.quietStreak,
        roundsToday: roundsTodayOf(round, day),
        moving: false,
      }),
    });

    return DUE_CHECK_SETTLED;
  }

  const morning = isMorningRoundAt(dueAt, timeZone);
  const moving = yield* workMoved(round, chief.value);

  if (morning || moving) {
    const steer = yield* ChiefOfStaffRoundSteer;

    yield* steer(userId, chief.value, {
      text: morning ? ROUND_PROMPT.MORNING : ROUND_PROMPT.ROUND,
      clientKey: roundKey(agentId, dueAt),
    });
  }

  const quietStreak = morning || moving ? 0 : round.quietStreak + 1;
  const roundsToday = roundsTodayOf(round, day) + 1;

  yield* advanceBookedRound(agentId, booked, {
    nextRoundAt: bookedAfter(round, { now, timeZone, quietStreak, roundsToday, moving }),
    lastRoundAt: new Date(now),
    quietStreak,
    roundsToday,
    roundsDay: day,
  });

  return DUE_CHECK_ACTED;
});

const overdueRounds = (now: number, graceMs: number, limit: number) =>
  Effect.map(roundsDueBy(new Date(now - graceMs), limit), (due) =>
    due.map((round) => ({ id: round.agentId, dueAt: round.dueAt.getTime() })),
  );

export const chiefOfStaffRoundDueCheck: DueCheckHandler = {
  handle: (agentId, dueAt) => roundRun(agentId, dueAt).pipe(Effect.annotateLogs({ agentId })),
  overdue: overdueRounds,
};
