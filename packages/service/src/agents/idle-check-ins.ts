import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  type Automation,
  advanceAutomationSchedule,
  idlePausedAutomations,
  pauseIdleAutomation,
  readAutomationToRun,
  resumeIdleAutomation,
} from "@repo/database/models/automation-store";
import { memberActiveSince, stampMessaged } from "@repo/database/models/presence-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { nextScheduledRun } from "@repo/features/automation-schedule";
import { AUTOMATION_PAUSED_REASON, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Clock, Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";
import { CHECK_IN_IDLE_AFTER, isChiefOfStaffCheckIn } from "./chief-of-staff-check-in.js";
import { chiefOfStaffRoundsMemberMessaged, roundsOn } from "./chief-of-staff-round-clock.js";
import { writeManagerSaid } from "./coder-host/manager-chat-row.js";

export const IDLE_CHECK_IN = {
  AFTER: CHECK_IN_IDLE_AFTER,
  WELCOME_BACK:
    "Welcome back! I paused your weekday check-ins while you were away. They're on again.",
} as const;

function nextRunOf(automation: Automation, now: number): Date | null {
  const { trigger } = automation;

  return trigger.kind === AUTOMATION_TRIGGER.SCHEDULE
    ? (nextScheduledRun(trigger, new Date(now)) ?? null)
    : null;
}

const welcomedBack = /* @__PURE__ */ Effect.fnUntraced(function* (automation: Automation) {
  if (automation.userId === null || automation.targetAgentId === null) return;
  const chief = yield* readAgent(automation.userId, automation.targetAgentId);

  if (
    Option.isNone(chief) ||
    chief.value.kind !== AGENT_KIND.MANAGER ||
    chief.value.archivedAt !== null
  ) {
    return;
  }

  yield* writeManagerSaid(chief.value, {
    clientKey: `idle-resumed-${automation.id}-${automation.updatedAt.getTime()}`,
    text: IDLE_CHECK_IN.WELCOME_BACK,
    attachments: [],
  });
});

const welcomedOrLogged = (automation: Automation) =>
  catchAllButInterrupt(welcomedBack(automation), (cause) =>
    Effect.logWarning(`a resumed check-in's welcome-back was not said: ${causeKind(cause)}`),
  );

const targetOf = (automation: Automation) =>
  automation.userId === null || automation.targetAgentId === null
    ? Effect.succeed(Option.none())
    : readAgent(automation.userId, automation.targetAgentId);

export const checkInFiringSkipped = /* @__PURE__ */ Effect.fnUntraced(function* (
  automationId: string,
): Effect.fn.Return<boolean, TaskStoreFailure, DatabaseServices> {
  const standing = yield* readAutomationToRun(automationId);

  if (Option.isNone(standing)) return false;
  const automation = standing.value;
  const now = yield* Clock.currentTimeMillis;
  const target = yield* targetOf(automation);
  const checkIn = Option.exists(target, (agent) => isChiefOfStaffCheckIn(automation, agent));

  if (checkIn && automation.userId !== null && (yield* roundsOn(automation.userId))) {
    if (automation.enabled)
      yield* advanceAutomationSchedule(automationId, nextRunOf(automation, now));

    return true;
  }

  const activeSince = new Date(now - Duration.toMillis(IDLE_CHECK_IN.AFTER));

  const ownerActive =
    automation.userId === null
      ? Effect.succeed(false)
      : Effect.flatMap(memberDb(automation.userId), (db) => memberActiveSince(db, activeSince));

  if (automation.pausedFor === AUTOMATION_PAUSED_REASON.IDLE) {
    if (!(yield* ownerActive)) return true;
    const back = yield* resumeIdleAutomation(automationId, nextRunOf(automation, now));

    if (Option.isNone(back)) return true;
    yield* welcomedOrLogged(back.value);

    return false;
  }

  if (!automation.enabled || !checkIn || (yield* ownerActive)) return false;

  const paused = yield* pauseIdleAutomation(automationId, activeSince);

  if (Option.isNone(paused)) return false;

  if (!(yield* ownerActive)) return true;
  const back = yield* resumeIdleAutomation(automationId, nextRunOf(automation, now));

  return Option.isNone(back);
});

const resumedOne = /* @__PURE__ */ Effect.fnUntraced(function* (
  automation: Automation,
  now: number,
  quietly: boolean,
) {
  const back = yield* resumeIdleAutomation(automation.id, nextRunOf(automation, now));

  if (Option.isNone(back) || quietly) return;
  yield* welcomedOrLogged(back.value);
});

const resumed = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string) {
  const paused = yield* idlePausedAutomations(userId);

  if (paused.length === 0) return;
  const now = yield* Clock.currentTimeMillis;
  const quietly = yield* Effect.orElseSucceed(roundsOn(userId), () => false);

  yield* Effect.forEach(
    paused,
    (automation) =>
      catchAllButInterrupt(resumedOne(automation, now, quietly), (cause) =>
        Effect.logWarning(`an idle check-in was not resumed: ${causeKind(cause)}`),
      ),
    { discard: true },
  );
});

export function idleCheckInsResumed(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return catchAllButInterrupt(resumed(userId), (cause) =>
    Effect.logWarning(`idle check-ins were not resumed: ${causeKind(cause)}`),
  );
}

export function memberMessaged(userId: string): Effect.Effect<void, never, DatabaseServices> {
  return Effect.andThen(
    catchAllButInterrupt(stampMessaged(userId), (cause) =>
      Effect.logWarning(`a member's message was not stamped: ${causeKind(cause)}`),
    ),
    afterResponse(
      "check-ins and rounds after a member's message",
      Effect.andThen(idleCheckInsResumed(userId), chiefOfStaffRoundsMemberMessaged(userId)),
    ),
  );
}
