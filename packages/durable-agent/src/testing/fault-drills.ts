import { BACKSTOP_CATCH, type BackstopCatch, createBackstopSweeper } from "../backstop.js";
import { PermanentError, RetryableError } from "../errors.js";
import { createInProcessEngine } from "../in-process/index.js";
import { POST_TURN_OUTCOME, runPostTurnSteps } from "../post-turn.js";
import { createRecoveryPolicy, RECOVERY_POLICY_DEFAULTS } from "../recovery-policy.js";
import {
  type AgentHost,
  CARRY_ON_REASON,
  FAILURE_KIND,
  hookToken,
  POST_TURN_POLICY,
  RECOVERY_ACTION_KIND,
  type RecoveryAction,
  startToken,
  TURN_STATUS,
  type TurnRecord,
  unreachable,
  WORKFLOW_KIND,
} from "../types.js";
import {
  FakeClock,
  HOST_CALL,
  MemoryAgentHost,
  MemoryStartOutbox,
  MemoryTurnStore,
  turnRecord,
} from "./memory.js";

export const FAULT_DRILL = {
  KILLED_POST_COMMIT_START: "killed_post_commit_start",
  LAPSED_LEASE: "lapsed_lease",
  EXPIRED_SANDBOX: "expired_sandbox",
  OFFLINE_HOST: "offline_host",
  RATE_LIMIT_BACKOFF: "rate_limit_backoff",
  TRANSIENT_POST_FAILURE: "transient_post_failure",
} as const;

export type FaultDrillName = (typeof FAULT_DRILL)[keyof typeof FAULT_DRILL];

export interface FaultDrill {
  readonly name: FaultDrillName;
  run(): Promise<readonly string[]>;
}

const MINUTE_MS = 60_000;

class Findings {
  readonly failures: string[] = [];

  expect(holds: boolean, message: string): void {
    if (!holds) this.failures.push(message);
  }

  same<T>(actual: T, expected: T, message: string): void {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);

    if (a !== e) this.failures.push(`${message}: expected ${e}, got ${a}`);
  }
}

const applyRecovery = async (
  host: AgentHost,
  turn: TurnRecord,
  action: RecoveryAction,
): Promise<void> => {
  switch (action.kind) {
    case RECOVERY_ACTION_KIND.NONE:
    case RECOVERY_ACTION_KIND.AWAIT_HOST:
      return;
    case RECOVERY_ACTION_KIND.REDELIVER:
      await host.redeliverUnstarted(turn.turnId, turn.attempt);

      return;
    case RECOVERY_ACTION_KIND.RELAUNCH_FRESH_SANDBOX:
      await host.relaunchFreshSandbox(turn.turnId, turn.attempt);
      await host.carryOnTurn(turn.turnId, CARRY_ON_REASON.RUNNER_LOST, action.note);

      return;
    case RECOVERY_ACTION_KIND.CARRY_ON:
      await host.carryOnTurn(turn.turnId, action.reason);

      return;
    default:
      unreachable(action);
  }
};

const killedPostCommitStart = async (): Promise<readonly string[]> => {
  const found = new Findings();
  const clock = new FakeClock();
  const store = new MemoryTurnStore();
  const outbox = new MemoryStartOutbox<{ readonly id: string }>(clock);
  const runs: string[] = [];

  const engine = createInProcessEngine({
    runTurn: async (run) => void runs.push(run.token),
    runTurnSettled: async (run) => void runs.push(run.token),
  });

  const sweeper = createBackstopSweeper({ store, engine });
  const armed = store.put(turnRecord({ turnId: "armed" }), clock.now());
  const lost = store.put(turnRecord({ turnId: "lost" }), clock.now());
  await outbox.armStart(
    { id: "tx-1" },
    startToken(WORKFLOW_KIND.TURN_RUN, armed.turnId),
    WORKFLOW_KIND.TURN_RUN,
    armed.turnId,
  );
  clock.advance(10_000);
  found.same(await outbox.fireDue(engine), 0, "the outbox fires nothing before its due check");
  clock.advance(20_000);
  found.same(
    await outbox.fireDue(engine),
    1,
    "the outbox starts the armed turn once its due check fires",
  );
  await engine.idle();
  found.same(runs, ["turn-run:armed"], "the armed turn runs once under its deterministic token");
  clock.advance(2 * MINUTE_MS);
  const sweep = await sweeper.sweep(clock.now());
  await engine.idle();
  found.same(
    sweep,
    { started: 1, reaped: 0, failed: 0 },
    "the backstop starts only the turn the outbox lost",
  );
  found.same(runs, ["turn-run:armed", "turn-run:lost"], "no turn runs twice");
  found.expect(
    store.get(lost.turnId).workflowStartedAtMs !== null,
    "the lost turn is stamped started",
  );
  found.expect(
    store.get(armed.turnId).workflowStartedAtMs !== null,
    "the armed turn is stamped started",
  );
  found.same(
    await sweeper.sweep(clock.now()),
    { started: 0, reaped: 0, failed: 0 },
    "a second sweep finds nothing",
  );

  return found.failures;
};

const lapsedLease = async (): Promise<readonly string[]> => {
  const found = new Findings();
  const clock = new FakeClock();
  const store = new MemoryTurnStore();
  const caught: BackstopCatch[] = [];
  const engine = createInProcessEngine({ runTurn: async () => {}, runTurnSettled: async () => {} });
  const sweeper = createBackstopSweeper({ store, engine, onCatch: (one) => void caught.push(one) });
  const running = { status: TURN_STATUS.RUNNING, startedAtMs: 0, workflowStartedAtMs: 0 } as const;
  store.put(turnRecord({ ...running, turnId: "lapsed", attempt: 2, leaseUntilMs: MINUTE_MS }));
  store.put(turnRecord({ ...running, turnId: "renewed", leaseUntilMs: MINUTE_MS }));
  clock.advance(10 * MINUTE_MS);
  store.update("renewed", { leaseUntilMs: clock.now() + 2 * MINUTE_MS });
  found.same(
    await sweeper.sweep(clock.now()),
    { started: 0, reaped: 0, failed: 0 },
    "a lease inside the grace window is left alone",
  );
  clock.advance(6 * MINUTE_MS + 1);
  found.same(
    await store.reapLapsedTurn("lapsed", 1, clock.now()),
    { reaped: false },
    "a stale attempt never reaps a newer run",
  );
  found.same(
    await sweeper.sweep(clock.now()),
    { started: 0, reaped: 1, failed: 0 },
    "the lapsed turn is reaped once",
  );
  found.same(
    store.get("lapsed").failureKind,
    FAILURE_KIND.LAPSED,
    "the reaped turn fails as lapsed",
  );
  found.same(store.get("renewed").status, TURN_STATUS.RUNNING, "the renewed turn keeps running");
  found.same(
    caught.map((one) => [one.kind, one.turn.turnId]),
    [[BACKSTOP_CATCH.LAPSED, "lapsed"]],
    "the reap is reported for alerting",
  );

  return found.failures;
};

const expiredSandbox = async (): Promise<readonly string[]> => {
  const found = new Findings();
  const policy = createRecoveryPolicy();
  const host = new MemoryAgentHost();
  const ctx = { recentRecoveries: 0, hostOnline: false, nowMs: 0 };

  const started = turnRecord({
    status: TURN_STATUS.FAILED,
    startedAtMs: 1,
    failureKind: FAILURE_KIND.SANDBOX_EXPIRED,
  });

  const action = policy.decide(started, ctx);
  found.same(
    action.kind,
    RECOVERY_ACTION_KIND.RELAUNCH_FRESH_SANDBOX,
    "a started turn whose sandbox expired relaunches fresh",
  );
  await applyRecovery(host, started, action);
  found.same(
    host.calls.map((one) => one.call),
    [HOST_CALL.RELAUNCH_FRESH_SANDBOX, HOST_CALL.CARRY_ON_TURN],
    "the host relaunches, then carries on",
  );

  const unstarted = turnRecord({
    status: TURN_STATUS.FAILED,
    failureKind: FAILURE_KIND.SANDBOX_EXPIRED,
  });

  found.same(
    policy.decide(unstarted, ctx).kind,
    RECOVERY_ACTION_KIND.REDELIVER,
    "an unstarted turn whose sandbox expired is redelivered",
  );

  return found.failures;
};

const offlineHost = async (): Promise<readonly string[]> => {
  const found = new Findings();
  const policy = createRecoveryPolicy();
  const host = new MemoryAgentHost();

  const dropped = turnRecord({
    status: TURN_STATUS.FAILED,
    startedAtMs: 1,
    hostId: "mac-1",
    failureKind: FAILURE_KIND.HOST_OFFLINE,
  });

  const ctx = async () => ({
    recentRecoveries: 0,
    hostOnline: await host.isHostOnline("mac-1"),
    nowMs: 0,
  });

  const waiting = policy.decide(dropped, await ctx());
  found.same(
    waiting.kind,
    RECOVERY_ACTION_KIND.AWAIT_HOST,
    "a started turn on an offline Mac waits for it",
  );
  const steps: string[] = [];

  const engine = createInProcessEngine({
    runTurn: async (run) => {
      steps.push("waiting");
      await run.waitForHook(hookToken.hostBack("mac-1"));
      steps.push("back");
      await applyRecovery(host, dropped, policy.decide(dropped, await ctx()));
    },
    runTurnSettled: async () => {},
  });

  await engine.startTurnRun(dropped.turnId, startToken(WORKFLOW_KIND.TURN_RUN, dropped.turnId));
  await Promise.resolve();
  found.same(host.calls, [], "nothing carries on while the Mac is away");
  host.online.add("mac-1");
  await engine.resumeHostBack("mac-1");
  await engine.idle();
  found.same(steps, ["waiting", "back"], "the host-back hook wakes the waiting run");
  found.same(
    host.calls,
    [
      {
        call: HOST_CALL.CARRY_ON_TURN,
        turnId: dropped.turnId,
        reason: CARRY_ON_REASON.HOST_RETURNED,
        note: undefined,
      },
    ],
    "the turn carries on once the Mac is back",
  );
  const unstarted = { ...dropped, startedAtMs: null, failureKind: FAILURE_KIND.LAUNCH_UNSTARTED };
  found.same(
    policy.decide(unstarted, { recentRecoveries: 0, hostOnline: false, nowMs: 0 }).kind,
    RECOVERY_ACTION_KIND.REDELIVER,
    "an unstarted launch is redelivered, never carried on",
  );

  return found.failures;
};

const rateLimitBackoff = async (): Promise<readonly string[]> => {
  const found = new Findings();

  const policy = createRecoveryPolicy({
    maxRecoveries: 6,
    rateLimitBackoffMs: 1_000,
    rateLimitBackoffCapMs: 5_000,
  });

  const limited = turnRecord({
    status: TURN_STATUS.FAILED,
    startedAtMs: 1,
    failureKind: FAILURE_KIND.RATE_LIMITED,
  });

  const backoffs = [0, 1, 2, 3, 4, 5].map((recentRecoveries) => {
    const action = policy.decide(limited, { recentRecoveries, hostOnline: false, nowMs: 0 });

    return action.kind === RECOVERY_ACTION_KIND.REDELIVER ? action.backoffMs : -1;
  });

  found.same(
    backoffs,
    [1_000, 2_000, 4_000, 5_000, 5_000, 5_000],
    "429 backoff doubles up to its cap",
  );
  found.same(
    policy.decide(limited, { recentRecoveries: 6, hostOnline: false, nowMs: 0 }).kind,
    RECOVERY_ACTION_KIND.NONE,
    "429 recovery stops at its bound",
  );
  const plan = { ...limited, failureKind: FAILURE_KIND.PLAN_LIMIT };
  found.same(
    createRecoveryPolicy().decide(plan, { recentRecoveries: 0, hostOnline: false, nowMs: 0 }).kind,
    RECOVERY_ACTION_KIND.NONE,
    "a plan limit is never retried",
  );
  found.expect(RECOVERY_POLICY_DEFAULTS.maxRecoveries > 0, "the default policy allows a recovery");

  return found.failures;
};

const transientPostFailure = async (): Promise<readonly string[]> => {
  const found = new Findings();
  const clock = new FakeClock();
  const posted: string[] = [];
  let slackTries = 0;
  let countTries = 0;

  const report = await runPostTurnSteps(
    [
      {
        name: "slack",
        policy: POST_TURN_POLICY.ONCE,
        run: async ({ turnId }) => {
          slackTries += 1;

          if (slackTries < 3) throw new RetryableError("slack 503", { retryAfterMs: 2_000 });
          posted.push(`slack:${turnId}`);
        },
      },
      {
        name: "count",
        policy: POST_TURN_POLICY.SAFE,
        run: async () => {
          countTries += 1;

          if (countTries < 2) throw new Error("connection reset");
        },
      },
      {
        name: "github",
        policy: POST_TURN_POLICY.ONCE,
        run: async () => {
          throw new PermanentError("github 404");
        },
      },
      {
        name: "unclear",
        policy: POST_TURN_POLICY.ONCE,
        run: async ({ turnId }) => {
          posted.push(`unclear:${turnId}`);
          throw new Error("socket hang up after send");
        },
      },
    ],
    { turnId: "turn-1" },
    { sleep: clock.sleep, maxAttempts: 4, backoffMs: 500 },
  );

  found.same(
    report.map((one) => [one.name, one.outcome, one.attempts]),
    [
      ["slack", POST_TURN_OUTCOME.DONE, 3],
      ["count", POST_TURN_OUTCOME.DONE, 2],
      ["github", POST_TURN_OUTCOME.FAILED, 1],
      ["unclear", POST_TURN_OUTCOME.FAILED, 1],
    ],
    "transient failures retry, permanent and unclear once-failures do not",
  );
  found.same(posted, ["slack:turn-1", "unclear:turn-1"], "nothing posts twice");
  found.same(clock.sleeps, [2_000, 2_000, 500], "retries wait as the error asks, else back off");

  return found.failures;
};

export const FAULT_DRILLS: readonly FaultDrill[] = [
  { name: FAULT_DRILL.KILLED_POST_COMMIT_START, run: killedPostCommitStart },
  { name: FAULT_DRILL.LAPSED_LEASE, run: lapsedLease },
  { name: FAULT_DRILL.EXPIRED_SANDBOX, run: expiredSandbox },
  { name: FAULT_DRILL.OFFLINE_HOST, run: offlineHost },
  { name: FAULT_DRILL.RATE_LIMIT_BACKOFF, run: rateLimitBackoff },
  { name: FAULT_DRILL.TRANSIENT_POST_FAILURE, run: transientPostFailure },
];
