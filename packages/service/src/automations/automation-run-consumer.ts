import {
  type Automation,
  advanceAutomationSchedule,
  automationRunToAct,
  pauseSpentAutomation,
} from "@repo/database/models/automation-store";
import { nextScheduledRun, onceInstant } from "@repo/features/automation-schedule";
import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  scheduleRunsOnce,
} from "@repo/features/automation-wire";
import { failureKind } from "@repo/runtime/effect";
import type { WireValue } from "@repo/wire";
import { Clock, type Context, Effect, Option, Schema } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { StartServices } from "../agents/coder-host/start.js";
import { checkInFiringSkipped } from "../agents/idle-check-ins.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import {
  type AutomationFiringMessage,
  automationFiringMessageSchema,
  recordFiring,
} from "./automation-cadence.js";
import { AUTOMATION_RUNS } from "./automation-run-bounds.js";
import { actOnAutomationRun, type SessionsForAccount } from "./automation-runs.js";

const scheduleMessageSchema = Schema.Struct({
  executionId: Schema.String,
  name: Schema.String,
  scheduledAt: Schema.String,
});

type ScheduleMessage = typeof scheduleMessageSchema.Type;

const decodeDelivered = Schema.decodeUnknownEffect(
  Schema.Union([automationFiringMessageSchema, scheduleMessageSchema]),
);

function scheduledFiring(message: ScheduleMessage, now: number): AutomationFiringMessage {
  return {
    automationId: message.name,
    dedupeKey: message.executionId,
    firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: Date.parse(message.scheduledAt) },
    firedAt: now,
  };
}

function spentAt(automation: Automation, dueAt: number): string | undefined {
  const { trigger } = automation;

  if (trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE || !scheduleRunsOnce(trigger)) return undefined;
  const instant = onceInstant(trigger);

  return instant !== undefined && instant.getTime() <= dueAt ? trigger.at : undefined;
}

const consumeAutomationRunMessage = /* @__PURE__ */ Effect.fn("web/consumeAutomationRunMessage")(
  function* (
    sessionsFor: SessionsForAccount,
    message: WireValue,
  ): Effect.fn.Return<void, unknown, StartServices> {
    const now = yield* Clock.currentTimeMillis;
    const delivered = yield* Effect.option(decodeDelivered(message));

    if (Option.isNone(delivered)) {
      return yield* Effect.logError("an automation-runs message did not decode; it is dropped");
    }

    const firing =
      "executionId" in delivered.value ? scheduledFiring(delivered.value, now) : delivered.value;

    if (
      firing.firing.kind === AUTOMATION_FIRING.SCHEDULE &&
      (yield* checkInFiringSkipped(firing.automationId))
    ) {
      return;
    }

    const automation = yield* recordFiring(firing);

    if (Option.isNone(automation)) return;
    const { trigger } = automation.value;

    if (
      firing.firing.kind === AUTOMATION_FIRING.SCHEDULE &&
      trigger.kind === AUTOMATION_TRIGGER.SCHEDULE
    ) {
      yield* advanceAutomationSchedule(
        firing.automationId,
        nextScheduledRun(trigger, new Date(now)) ?? null,
      );
    }

    const run = yield* automationRunToAct(firing.automationId, firing.dedupeKey);

    if (Option.isSome(run) && run.value.status === AUTOMATION_RUN_STATUS.QUEUED) {
      yield* actOnAutomationRun(sessionsFor, run.value);
    }

    const spent =
      firing.firing.kind === AUTOMATION_FIRING.SCHEDULE
        ? spentAt(automation.value, firing.firing.dueAt)
        : undefined;

    if (spent !== undefined) yield* pauseSpentAutomation(firing.automationId, spent);
  },
);

export function automationRunsHandler(
  services: Context.Context<StartServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(services, AUTOMATION_RUNS.TOPIC, (message) =>
    consumeAutomationRunMessage(routedSessions, message).pipe(
      Effect.as(QUEUE_ACKNOWLEDGED),
      Effect.tapCause((cause) =>
        Effect.logWarning(`an automation run's delivery will come again: ${failureKind(cause)}`),
      ),
    ),
  );
}
