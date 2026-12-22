import {
  CARRY_ON_REASON,
  FAILURE_KIND,
  type FailureKind,
  RECOVERY_ACTION_KIND,
  type RecoveryAction,
  type RecoveryContext,
  type RecoveryPolicy,
  TURN_STATUS,
  type TurnRecord,
  unreachable,
} from "./types.js";

export interface RecoveryPolicyOptions {
  readonly maxRecoveries: number;
  readonly redeliverBackoffMs: number;
  readonly rateLimitBackoffMs: number;
  readonly rateLimitBackoffCapMs: number;
  readonly awaitHostTimeoutMs: number;
}

export const RECOVERY_POLICY_DEFAULTS: RecoveryPolicyOptions = {
  maxRecoveries: 3,
  redeliverBackoffMs: 5_000,
  rateLimitBackoffMs: 30_000,
  rateLimitBackoffCapMs: 10 * 60_000,
  awaitHostTimeoutMs: 15 * 60_000,
};

export const FRESH_SANDBOX_NOTE =
  "The saved sandbox expired, so the turn carries on in a fresh one: files that were never pushed are gone.";

const NONE: RecoveryAction = { kind: RECOVERY_ACTION_KIND.NONE };

const CARRY_ON_RUNNER_LOST: RecoveryAction = {
  kind: RECOVERY_ACTION_KIND.CARRY_ON,
  reason: CARRY_ON_REASON.RUNNER_LOST,
};

const backoff = (base: number, cap: number, recoveries: number): number =>
  Math.min(cap, base * 2 ** Math.max(0, recoveries));

const isRecoverable = (kind: FailureKind): boolean =>
  kind !== FAILURE_KIND.FATAL && kind !== FAILURE_KIND.PLAN_LIMIT;

const redeliver = (
  options: RecoveryPolicyOptions,
  kind: FailureKind,
  recoveries: number,
): RecoveryAction => ({
  kind: RECOVERY_ACTION_KIND.REDELIVER,
  backoffMs:
    kind === FAILURE_KIND.RATE_LIMITED
      ? backoff(options.rateLimitBackoffMs, options.rateLimitBackoffCapMs, recoveries)
      : options.redeliverBackoffMs,
});

const decideStarted = (
  options: RecoveryPolicyOptions,
  turn: TurnRecord,
  kind: FailureKind,
  ctx: RecoveryContext,
): RecoveryAction => {
  switch (kind) {
    case FAILURE_KIND.SANDBOX_EXPIRED:
      return { kind: RECOVERY_ACTION_KIND.RELAUNCH_FRESH_SANDBOX, note: FRESH_SANDBOX_NOTE };
    case FAILURE_KIND.HOST_OFFLINE:
      if (turn.hostId === null) return CARRY_ON_RUNNER_LOST;

      if (ctx.hostOnline) {
        return { kind: RECOVERY_ACTION_KIND.CARRY_ON, reason: CARRY_ON_REASON.HOST_RETURNED };
      }

      return {
        kind: RECOVERY_ACTION_KIND.AWAIT_HOST,
        hostId: turn.hostId,
        timeoutMs: options.awaitHostTimeoutMs,
      };
    case FAILURE_KIND.CHECKOUT_TRANSIENT:
    case FAILURE_KIND.RATE_LIMITED:
      return redeliver(options, kind, ctx.recentRecoveries);
    case FAILURE_KIND.LAUNCH_UNSTARTED:
    case FAILURE_KIND.RUNNER_LOST:
    case FAILURE_KIND.LAPSED:
      return CARRY_ON_RUNNER_LOST;
    case FAILURE_KIND.PLAN_LIMIT:
    case FAILURE_KIND.FATAL:
      return NONE;
    default:
      return unreachable(kind);
  }
};

export const createRecoveryPolicy = (
  overrides: Partial<RecoveryPolicyOptions> = {},
): RecoveryPolicy => {
  const options: RecoveryPolicyOptions = { ...RECOVERY_POLICY_DEFAULTS, ...overrides };

  return {
    decide: (turn, ctx) => {
      const kind = turn.failureKind;

      if (kind === null || !isRecoverable(kind)) return NONE;

      if (turn.status === TURN_STATUS.COMPLETED || turn.status === TURN_STATUS.CANCELED)
        return NONE;

      if (ctx.recentRecoveries >= options.maxRecoveries) return NONE;

      if (turn.startedAtMs === null) return redeliver(options, kind, ctx.recentRecoveries);

      return decideStarted(options, turn, kind, ctx);
    },
  };
};
