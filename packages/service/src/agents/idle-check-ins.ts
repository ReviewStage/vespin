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
import { AGENT_KIND } from "@repo/features/agent-wire";
import { nextScheduledRun } from "@repo/features/automation-schedule";
import { AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { catchAllButInterrupt, causeKind } from "@repo/runtime/effect";
import { Clock, Duration, Effect, Option } from "effect";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { isChiefOfStaffCheckIn } from "./chief-of-staff-check-in.js";
import { writeManagerSaid } from "./coder-host/manager-chat-row.js";

export const IDLE_CHECK_IN = {
  AFTER: Duration.days(7),
  WELCOME_BACK:
    "Welcome back! I paused your weekday check-ins while you were away. They're on again.",
} as const;

const scheduleKept = /* @__PURE__ */ Effect.fnUntraced(function* (automation: Automation) {
  const cadence = yield* AutomationCadence;
  yield* cadence
    .keep(automation)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `an idle check-in's schedule was not kept: ${failure.code ?? "unreachable"}`,
        ),
      ),
    );
});

const pausedIfIdle = /* @__PURE__ */ Effect.fnUntraced(function* (automationId: string) {
  const standing = yield* readAutomationToRun(automationId);

  if (Option.isNone(standing) || !standing.value.enabled) return false;
  const automation = standing.value;

  if (automation.targetAgentId === null) return false;
  const target = yield* readAgent(automation.userId, automation.targetAgentId);

  if (Option.isNone(target) || !isChiefOfStaffCheckIn(automation, target.value)) return false;

  const now = yield* Clock.currentTimeMillis;
  const activeSince = new Date(now - Duration.toMillis(IDLE_CHECK_IN.AFTER));
  const paused = yield* pauseIdleAutomation(automationId, activeSince);

  if (Option.isNone(paused)) return false;
  yield* scheduleKept(paused.value);

  return true;
});

export function idleCheckInPaused(
  automationId: string,
): Effect.Effect<boolean, never, DatabaseServices> {
  return catchAllButInterrupt(pausedIfIdle(automationId), (cause) =>
    Effect.as(Effect.logWarning(`an idle check-in was not paused: ${causeKind(cause)}`), false),
  );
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

const resumed = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string) {
  const paused = yield* idlePausedAutomations(userId);

  if (paused.length === 0) return;
  const now = new Date(yield* Clock.currentTimeMillis);

  yield* Effect.forEach(
    paused,
    (automation) =>
      Effect.gen(function* () {
        const { trigger } = automation;

        const nextRunAt =
          trigger.kind === AUTOMATION_TRIGGER.SCHEDULE
            ? (nextScheduledRun(trigger, now) ?? null)
            : null;

        const back = yield* resumeIdleAutomation(automation.id, nextRunAt);

        if (Option.isNone(back)) return;
        yield* scheduleKept(back.value);
        yield* welcomedBack(back.value);
      }),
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
    idleCheckInsResumed(userId),
  );
}
