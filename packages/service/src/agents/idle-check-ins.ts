import type { DatabaseServices } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import {
  type Automation,
  idlePausedAutomations,
  pauseIdleAutomation,
  readAutomationToRun,
  resumeIdleAutomation,
} from "@repo/database/models/automation-store";
import { stampMessaged } from "@repo/database/models/presence-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { nextScheduledRun } from "@repo/features/automation-schedule";
import { AUTOMATION_PAUSED_REASON, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Clock, Duration, Effect, Option } from "effect";
import { CHECK_IN_IDLE_AFTER, isChiefOfStaffCheckIn } from "./chief-of-staff-check-in.js";
import { chiefOfStaffRoundsMemberMessaged } from "./chief-of-staff-round-clock.js";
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
  if (automation.targetAgentId === null) return;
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

const skippedIfIdle = /* @__PURE__ */ Effect.fnUntraced(function* (automationId: string) {
  const standing = yield* readAutomationToRun(automationId);

  if (Option.isNone(standing)) return false;
  const automation = standing.value;
  const now = yield* Clock.currentTimeMillis;
  const activeSince = new Date(now - Duration.toMillis(IDLE_CHECK_IN.AFTER));

  if (automation.pausedFor === AUTOMATION_PAUSED_REASON.IDLE) {
    const back = yield* resumeIdleAutomation(automationId, nextRunOf(automation, now), activeSince);

    if (Option.isNone(back)) return true;
    yield* welcomedOrLogged(back.value);

    return false;
  }

  if (!automation.enabled || automation.targetAgentId === null) return false;
  const target = yield* readAgent(automation.userId, automation.targetAgentId);

  if (Option.isNone(target) || !isChiefOfStaffCheckIn(automation, target.value)) return false;

  const paused = yield* pauseIdleAutomation(automationId, activeSince);

  if (Option.isNone(paused)) return false;

  const back = yield* resumeIdleAutomation(automationId, nextRunOf(automation, now), activeSince);

  return Option.isNone(back);
});

export function idleCheckInSkipped(
  automationId: string,
): Effect.Effect<boolean, TaskStoreFailure, DatabaseServices> {
  return skippedIfIdle(automationId);
}

const resumedOne = /* @__PURE__ */ Effect.fnUntraced(function* (
  automation: Automation,
  now: number,
) {
  const back = yield* resumeIdleAutomation(automation.id, nextRunOf(automation, now));

  if (Option.isNone(back)) return;
  yield* welcomedOrLogged(back.value);
});

const resumed = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string) {
  const paused = yield* idlePausedAutomations(userId);

  if (paused.length === 0) return;
  const now = yield* Clock.currentTimeMillis;

  yield* Effect.forEach(
    paused,
    (automation) =>
      catchAllButInterrupt(resumedOne(automation, now), (cause) =>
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
    Effect.andThen(idleCheckInsResumed(userId), chiefOfStaffRoundsMemberMessaged(userId)),
  );
}
