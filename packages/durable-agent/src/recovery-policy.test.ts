import { describe, expect, it } from "vitest";
import {
  CARRY_ON_REASON,
  createRecoveryPolicy,
  FAILURE_KIND,
  type FailureKind,
  FRESH_SANDBOX_NOTE,
  RECOVERY_ACTION_KIND,
  RECOVERY_POLICY_DEFAULTS,
  type RecoveryAction,
  TURN_STATUS,
} from "./index.js";
import { turnRecord } from "./testing/index.js";

const policy = createRecoveryPolicy();
const ctx = { recentRecoveries: 0, hostOnline: false, nowMs: 0 };

const failed = (
  failureKind: FailureKind,
  startedAtMs: number | null,
  hostId: string | null = null,
) => turnRecord({ status: TURN_STATUS.FAILED, failureKind, startedAtMs, hostId });

const REDELIVER: RecoveryAction = {
  kind: RECOVERY_ACTION_KIND.REDELIVER,
  backoffMs: RECOVERY_POLICY_DEFAULTS.redeliverBackoffMs,
};

const CARRY_ON_LOST: RecoveryAction = {
  kind: RECOVERY_ACTION_KIND.CARRY_ON,
  reason: CARRY_ON_REASON.RUNNER_LOST,
};

const NONE: RecoveryAction = { kind: RECOVERY_ACTION_KIND.NONE };

describe("RecoveryPolicy.decide", () => {
  it.each([
    [
      FAILURE_KIND.SANDBOX_EXPIRED,
      { kind: RECOVERY_ACTION_KIND.RELAUNCH_FRESH_SANDBOX, note: FRESH_SANDBOX_NOTE },
    ],
    [FAILURE_KIND.RUNNER_LOST, CARRY_ON_LOST],
    [FAILURE_KIND.LAPSED, CARRY_ON_LOST],
    [FAILURE_KIND.LAUNCH_UNSTARTED, CARRY_ON_LOST],
    [FAILURE_KIND.CHECKOUT_TRANSIENT, REDELIVER],
    [
      FAILURE_KIND.RATE_LIMITED,
      {
        kind: RECOVERY_ACTION_KIND.REDELIVER,
        backoffMs: RECOVERY_POLICY_DEFAULTS.rateLimitBackoffMs,
      },
    ],
    [FAILURE_KIND.HOST_OFFLINE, CARRY_ON_LOST],
    [FAILURE_KIND.PLAN_LIMIT, NONE],
    [FAILURE_KIND.FATAL, NONE],
  ] as const)("recovers a started cloud turn that failed as %s", (kind, expected) => {
    expect(policy.decide(failed(kind, 1_000), ctx)).toEqual(expected);
  });

  it.each([
    FAILURE_KIND.LAUNCH_UNSTARTED,
    FAILURE_KIND.HOST_OFFLINE,
    FAILURE_KIND.RUNNER_LOST,
    FAILURE_KIND.LAPSED,
    FAILURE_KIND.SANDBOX_EXPIRED,
    FAILURE_KIND.CHECKOUT_TRANSIENT,
  ])("redelivers an unstarted turn that failed as %s, never carrying it on", (kind) => {
    expect(policy.decide(failed(kind, null, "mac-1"), ctx)).toEqual(REDELIVER);
    expect(policy.decide(failed(kind, null, "mac-1"), { ...ctx, hostOnline: true })).toEqual(
      REDELIVER,
    );
  });

  it("waits for an offline Mac that dropped a started turn", () => {
    expect(policy.decide(failed(FAILURE_KIND.HOST_OFFLINE, 1_000, "mac-1"), ctx)).toEqual({
      kind: RECOVERY_ACTION_KIND.AWAIT_HOST,
      hostId: "mac-1",
      timeoutMs: RECOVERY_POLICY_DEFAULTS.awaitHostTimeoutMs,
    });
  });

  it("carries a started turn on once its Mac is back", () => {
    expect(
      policy.decide(failed(FAILURE_KIND.HOST_OFFLINE, 1_000, "mac-1"), {
        ...ctx,
        hostOnline: true,
      }),
    ).toEqual({ kind: RECOVERY_ACTION_KIND.CARRY_ON, reason: CARRY_ON_REASON.HOST_RETURNED });
  });

  it("stops recovering once the agent reaches its bound", () => {
    const bounded = createRecoveryPolicy({ maxRecoveries: 2 });
    const turn = failed(FAILURE_KIND.RUNNER_LOST, 1_000);
    expect(bounded.decide(turn, { ...ctx, recentRecoveries: 1 })).toEqual(CARRY_ON_LOST);
    expect(bounded.decide(turn, { ...ctx, recentRecoveries: 2 })).toEqual(NONE);
    expect(
      bounded.decide(failed(FAILURE_KIND.LAUNCH_UNSTARTED, null), { ...ctx, recentRecoveries: 2 }),
    ).toEqual(NONE);
  });

  it("caps rate-limit backoff", () => {
    const capped = createRecoveryPolicy({
      maxRecoveries: 10,
      rateLimitBackoffMs: 100,
      rateLimitBackoffCapMs: 250,
    });

    const backoffs = [0, 1, 2].map((recentRecoveries) =>
      capped.decide(failed(FAILURE_KIND.RATE_LIMITED, 1_000), { ...ctx, recentRecoveries }),
    );

    expect(backoffs).toEqual(
      [100, 200, 250].map((backoffMs) => ({ kind: RECOVERY_ACTION_KIND.REDELIVER, backoffMs })),
    );
  });

  it("leaves a turn with no failure, or one that completed or was canceled, alone", () => {
    expect(policy.decide(turnRecord({ status: TURN_STATUS.RUNNING, startedAtMs: 1 }), ctx)).toEqual(
      NONE,
    );

    for (const status of [TURN_STATUS.COMPLETED, TURN_STATUS.CANCELED]) {
      expect(policy.decide({ ...failed(FAILURE_KIND.RUNNER_LOST, 1), status }, ctx)).toEqual(NONE);
    }
  });
});
