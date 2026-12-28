import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Automation,
  pauseAutomationsOfLeaver,
  pauseAutomationsOfManager,
  readAutomationToRun,
  recordAutomationRun,
  type ScheduledAutomation,
  settleAutomationRun,
} from "@repo/database/models/automation-store";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import { onceInstant } from "@repo/features/automation-schedule";
import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  automationFiringSchema,
  type ScheduleTrigger,
  scheduleRunsOnce,
} from "@repo/features/automation-wire";
import { send } from "@vercel/queue";
import { type Schedule, Schedules, SchedulesApiError } from "@vercel/schedules";
import {
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { AUTOMATION_RUNS } from "./automation-run-bounds.js";

export const automationFiringMessageSchema = Schema.Struct({
  automationId: Schema.String,
  dedupeKey: Schema.String,
  firing: automationFiringSchema,
  firedAt: Schema.Number,
  payload: Schema.optionalKey(Schema.String),
  retryOf: Schema.optionalKey(Schema.String),
});

export type AutomationFiringMessage = typeof automationFiringMessageSchema.Type;

const CADENCE_OPERATION = {
  KEEP: "keep",
  FORGET: "forget",
  PUBLISH: "publish",
} as const;

type CadenceOperation = (typeof CADENCE_OPERATION)[keyof typeof CADENCE_OPERATION];

export class AutomationCadenceUnavailable extends Data.TaggedError("AutomationCadenceUnavailable")<{
  readonly operation: CadenceOperation;
  readonly code: string | undefined;
}> {}

export function cadenceOrUnavailable<A, R>(
  effect: Effect.Effect<A, AutomationCadenceUnavailable | TaskStoreFailure, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return effect.pipe(
    Effect.tapError((failure) =>
      failure instanceof AutomationCadenceUnavailable
        ? Effect.logWarning(
            `Vercel did not take an automation's ${failure.operation}: ${failure.code ?? "unreachable"}`,
          )
        : logStoreFailure(failure),
    ),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

type CadencedAutomation = Pick<
  ScheduledAutomation,
  "id" | "organizationId" | "enabled" | "trigger"
>;

export interface AutomationCadenceService {
  readonly keep: (
    automation: CadencedAutomation,
  ) => Effect.Effect<void, AutomationCadenceUnavailable>;
  readonly forget: (
    automation: Pick<CadencedAutomation, "id" | "organizationId">,
  ) => Effect.Effect<void, AutomationCadenceUnavailable>;
  readonly publish: (
    firing: AutomationFiringMessage,
    delay?: Duration.Duration,
  ) => Effect.Effect<void, AutomationCadenceUnavailable | TaskStoreFailure, DatabaseServices>;
}

export const recordFiring = Effect.fnUntraced(function* (firing: AutomationFiringMessage) {
  const automation = yield* readAutomationToRun(firing.automationId);

  if (Option.isNone(automation)) return Option.none<Automation>();
  yield* recordAutomationRun(automation.value, {
    dedupeKey: firing.dedupeKey,
    firing: firing.firing,
    firedAt: new Date(firing.firedAt),
    ...(firing.payload === undefined ? undefined : { payload: firing.payload }),
    ...(firing.retryOf === undefined ? undefined : { retryOf: firing.retryOf }),
  });

  return automation;
});

const RECORDED_ONLY: AutomationCadenceService = {
  keep: () => Effect.void,
  forget: () => Effect.void,
  publish: (firing) => Effect.asVoid(recordFiring(firing)),
};

function codeOf(cause: unknown): string | undefined {
  return cause instanceof SchedulesApiError ? cause.code : undefined;
}

function vercelCall<A>(
  operation: CadenceOperation,
  call: () => Promise<A>,
): Effect.Effect<A, AutomationCadenceUnavailable> {
  return Effect.tryPromise({
    try: call,
    catch: (failure) => new AutomationCadenceUnavailable({ operation, code: codeOf(failure) }),
  });
}

const NOT_FOUND = "not_found";

const PUBLISH_TIMED_OUT = "timed_out";

const REWRITE_REFUSED: readonly string[] = [
  "schedule_type_change_not_allowed",
  "schedule_single_at_passed",
];

function expressionOf(trigger: ScheduleTrigger): Schedule["expression"] {
  return scheduleRunsOnce(trigger)
    ? { type: "single", at: trigger.at }
    : { type: "cron", cron: trigger.cron };
}

function neverFires(
  automation: CadencedAutomation,
  trigger: ScheduleTrigger,
  now: number,
): boolean {
  if (!scheduleRunsOnce(trigger)) return false;
  const instant = onceInstant(trigger);

  return !automation.enabled || instant === undefined || instant.getTime() <= now;
}

const forgetSchedule = (automation: Pick<CadencedAutomation, "id" | "organizationId">) =>
  vercelCall(CADENCE_OPERATION.FORGET, () =>
    Schedules.delete({ name: automation.id, namespace: automation.organizationId }),
  ).pipe(
    Effect.catchIf(
      (failure) => failure.code === NOT_FOUND,
      () => Effect.void,
    ),
  );

const keepSchedule = Effect.fnUntraced(function* (automation: CadencedAutomation) {
  const { trigger } = automation;

  if (trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return yield* forgetSchedule(automation);

  if (neverFires(automation, trigger, yield* Clock.currentTimeMillis)) {
    return yield* forgetSchedule(automation);
  }

  const identity = { name: automation.id, namespace: automation.organizationId };

  const cadence = {
    expression: expressionOf(trigger),
    timezone: trigger.timezone,
    target: { topic: AUTOMATION_RUNS.TOPIC },
  } as const;

  const made = () =>
    vercelCall(CADENCE_OPERATION.KEEP, () => Schedules.create({ ...identity, ...cadence }));

  const kept: Schedule = yield* vercelCall(CADENCE_OPERATION.KEEP, () =>
    Schedules.update({ ...identity, ...cadence }),
  ).pipe(
    Effect.catchIf((failure) => failure.code === NOT_FOUND, made),
    Effect.catchIf(
      (failure) => failure.code !== undefined && REWRITE_REFUSED.includes(failure.code),
      () => Effect.andThen(forgetSchedule(automation), made),
    ),
  );

  const active = kept.state === "active";

  if (automation.enabled && !active) {
    yield* vercelCall(CADENCE_OPERATION.KEEP, () => Schedules.enable(identity));
  }

  if (!automation.enabled && active) {
    yield* vercelCall(CADENCE_OPERATION.KEEP, () => Schedules.disable(identity));
  }
});

const VERCEL_CADENCE: AutomationCadenceService = {
  keep: keepSchedule,
  forget: forgetSchedule,
  publish: (firing, delay) =>
    Effect.asVoid(
      vercelCall(CADENCE_OPERATION.PUBLISH, () =>
        send(
          AUTOMATION_RUNS.TOPIC,
          firing,
          delay === undefined ? undefined : { delaySeconds: Duration.toSeconds(delay) },
        ),
      ).pipe(
        Effect.timeoutOrElse({
          duration: AUTOMATION_RUNS.PUBLISH_WAIT,
          orElse: () =>
            Effect.fail(
              new AutomationCadenceUnavailable({
                operation: CADENCE_OPERATION.PUBLISH,
                code: PUBLISH_TIMED_OUT,
              }),
            ),
        }),
      ),
    ),
};

export const AutomationCadence = Context.Reference<AutomationCadenceService>(
  "@repo/service/AutomationCadence",
  { defaultValue: () => RECORDED_ONLY },
);

export const schedulesForgotten = Effect.fnUntraced(function* (
  schedules: readonly Pick<CadencedAutomation, "id" | "organizationId">[],
) {
  const cadence = yield* AutomationCadence;
  yield* Effect.forEach(
    schedules,
    (schedule) =>
      cadence
        .forget(schedule)
        .pipe(
          Effect.catch((failure) =>
            Effect.logWarning(
              `a deleted automation's schedule stands: ${failure.code ?? "unreachable"}`,
            ),
          ),
        ),
    { discard: true },
  );
});

const creatorLeftRecorded = Effect.fnUntraced(function* (automation: Automation) {
  const run = yield* recordAutomationRun(automation, {
    dedupeKey: randomUUID(),
    firing: { kind: AUTOMATION_FIRING.MANUAL },
    firedAt: new Date(yield* Clock.currentTimeMillis),
  });

  if (Option.isNone(run)) return;
  yield* settleAutomationRun(run.value.id, {
    status: AUTOMATION_RUN_STATUS.FAILED,
    reason: AUTOMATION_RUN_REASON.CREATOR_LEFT,
  });
});

export const pauseKept = Effect.fnUntraced(function* (automation: Automation) {
  yield* (yield* AutomationCadence)
    .keep(automation)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `a paused automation's schedule stands: ${failure.code ?? "unreachable"}`,
        ),
      ),
    );
});

export const managerAutomationsPaused = (managerId: string) =>
  Effect.flatMap(pauseAutomationsOfManager(managerId), (paused) =>
    Effect.forEach(paused, pauseKept, { discard: true }),
  );

export const leaverAutomationsPaused = Effect.fnUntraced(function* (
  organizationId: string,
  userId: string | null,
  fired?: string,
) {
  const paused = yield* pauseAutomationsOfLeaver(organizationId, userId);
  yield* Effect.forEach(
    paused,
    (automation) =>
      Effect.andThen(
        pauseKept(automation),
        automation.id === fired ? Effect.void : creatorLeftRecorded(automation),
      ),
    { discard: true },
  );
});

export const automationCadenceFromEnvironment = Layer.effect(
  AutomationCadence,
  Effect.map(Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)), (deployment) =>
    Option.contains(deployment, DEPLOYMENT_ENVIRONMENT.PRODUCTION) ? VERCEL_CADENCE : RECORDED_ONLY,
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);
