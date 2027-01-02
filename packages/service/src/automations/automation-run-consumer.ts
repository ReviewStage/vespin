import {
  type Automation,
  advanceAutomationSchedule,
  automationRunToAct,
  automationsDueBy,
  pauseSpentAutomation,
} from "@repo/database/models/automation-store";
import { nextScheduledRun, onceInstant } from "@repo/features/automation-schedule";
import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  scheduleRunsOnce,
} from "@repo/features/automation-wire";
import { causeKind } from "@repo/runtime/effect";
import type { WireValue } from "@repo/wire";
import {
  Clock,
  Config,
  ConfigProvider,
  type Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { StartServices } from "../agents/coder-host/start.js";
import { checkInFiringSkipped } from "../agents/idle-check-ins.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { deliveredInProcess } from "../queues/in-process-delivery.js";
import {
  QUEUE_ACKNOWLEDGED,
  QUEUE_UNDECODABLE,
  type QueueAnswer,
  queueConsumer,
} from "../queues/queue-consumer.js";
import {
  AutomationCadence,
  type AutomationCadenceService,
  type AutomationFiringMessage,
  automationFiringMessageSchema,
  RECORDED_ONLY,
  recordFiring,
  VERCEL_CADENCE,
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

const consumeFiring = /* @__PURE__ */ Effect.fn("web/consumeAutomationFiring")(function* (
  sessionsFor: SessionsForAccount,
  firing: AutomationFiringMessage,
): Effect.fn.Return<void, unknown, StartServices> {
  const now = yield* Clock.currentTimeMillis;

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
});

const consumeAutomationRunMessage = /* @__PURE__ */ Effect.fn("web/consumeAutomationRunMessage")(
  function* (
    sessionsFor: SessionsForAccount,
    message: WireValue,
  ): Effect.fn.Return<QueueAnswer, unknown, StartServices> {
    const now = yield* Clock.currentTimeMillis;
    const delivered = yield* Effect.option(decodeDelivered(message));

    if (Option.isNone(delivered)) {
      yield* Effect.logError("an automation-runs message did not decode; it is dropped");

      return QUEUE_UNDECODABLE;
    }

    yield* consumeFiring(
      sessionsFor,
      "executionId" in delivered.value ? scheduledFiring(delivered.value, now) : delivered.value,
    );

    return QUEUE_ACKNOWLEDGED;
  },
);

function inProcessCadence(services: Context.Context<StartServices>): AutomationCadenceService {
  const kept = new Map<string, number>();

  const publish = (firing: AutomationFiringMessage, delay = Duration.zero) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      deliveredInProcess({
        queue: AUTOMATION_RUNS.TOPIC,
        consume: () => consumeFiring(routedSessions, firing),
        delay,
        until: now + Duration.toMillis(Duration.sum(delay, AUTOMATION_RUNS.RETAINED_PAST_DUE)),
        again: AUTOMATION_RUNS.FAILED_AGAIN,
        label: "an automation run",
      }),
    ).pipe(Effect.provideContext(services), Effect.provideService(AutomationCadence, cadence));

  const cadence: AutomationCadenceService = {
    keep: () => Effect.void,
    forget: () => Effect.void,
    publish,
    fireDue: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const due = yield* automationsDueBy(new Date(now), AUTOMATION_RUNS.DUE_PER_SWEEP);

      let fired = 0;

      for (const [key, until] of kept) if (until <= now) kept.delete(key);

      for (const { id, dueAt } of due) {
        const key = JSON.stringify([id, dueAt.getTime()]);

        if (kept.has(key)) continue;
        kept.set(key, now + Duration.toMillis(AUTOMATION_RUNS.RETAINED_PAST_DUE));
        yield* publish({
          automationId: id,
          dedupeKey: JSON.stringify(["schedule", dueAt.getTime()]),
          firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: dueAt.getTime() },
          firedAt: now,
        });
        fired += 1;
      }

      return fired;
    }),
  };

  return cadence;
}

export const automationCadenceFromEnvironment = Layer.effect(
  AutomationCadence,
  Effect.gen(function* () {
    const deployment = Option.getOrUndefined(
      yield* Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)).pipe(
        Effect.provideServiceEffect(
          ConfigProvider.ConfigProvider,
          Effect.sync(() => ConfigProvider.fromEnv()),
        ),
      ),
    );

    if (deployment === DEPLOYMENT_ENVIRONMENT.PRODUCTION) return VERCEL_CADENCE;

    if (deployment === DEPLOYMENT_ENVIRONMENT.PREVIEW) return RECORDED_ONLY;

    return inProcessCadence(yield* Effect.context<StartServices>());
  }),
);

export function automationRunsHandler(
  services: Context.Context<StartServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(services, AUTOMATION_RUNS.TOPIC, (message) =>
    consumeAutomationRunMessage(routedSessions, message).pipe(
      Effect.tapCause((cause) =>
        Effect.logWarning(`an automation run's delivery will come again: ${causeKind(cause)}`),
      ),
    ),
  );
}
