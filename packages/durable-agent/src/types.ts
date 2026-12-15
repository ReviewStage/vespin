export const TURN_STATUS = {
  QUEUED: "queued",
  RUNNING: "running",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELED: "canceled",
} as const;

export type TurnStatus = (typeof TURN_STATUS)[keyof typeof TURN_STATUS];

export const FAILURE_KIND = {
  SANDBOX_EXPIRED: "sandbox_expired",
  HOST_OFFLINE: "host_offline",
  LAUNCH_UNSTARTED: "launch_unstarted",
  CHECKOUT_TRANSIENT: "checkout_transient",
  RATE_LIMITED: "rate_limited",
  PLAN_LIMIT: "plan_limit",
  RUNNER_LOST: "runner_lost",
  LAPSED: "lapsed",
  FATAL: "fatal",
} as const;

export type FailureKind = (typeof FAILURE_KIND)[keyof typeof FAILURE_KIND];

export const SUPERVISOR = {
  WORKFLOW: "workflow",
  LEGACY: "legacy",
} as const;

export type Supervisor = (typeof SUPERVISOR)[keyof typeof SUPERVISOR];

export const WORKFLOW_KIND = {
  TURN_RUN: "turn_run",
  TURN_SETTLED: "turn_settled",
} as const;

export type WorkflowKind = (typeof WORKFLOW_KIND)[keyof typeof WORKFLOW_KIND];

export const CARRY_ON_REASON = {
  RUNNER_LOST: "runner_lost",
  HOST_RETURNED: "host_returned",
} as const;

export type CarryOnReason = (typeof CARRY_ON_REASON)[keyof typeof CARRY_ON_REASON];

export interface TurnRecord {
  readonly turnId: string;
  readonly agentId: string;
  readonly attempt: number;
  readonly status: TurnStatus;
  readonly startedAtMs: number | null;
  readonly settledAtMs: number | null;
  readonly leaseUntilMs: number | null;
  readonly supervisor: Supervisor | null;
  readonly workflowStartedAtMs: number | null;
  readonly failureKind: FailureKind | null;
  readonly hostId: string | null;
}

export interface TurnStore {
  readTurn(turnId: string): Promise<TurnRecord | null>;
  markWorkflowStarted(turnId: string, kind: WorkflowKind, atMs: number): Promise<void>;
  reapLapsedTurn(
    turnId: string,
    expectedAttempt: number,
    nowMs: number,
  ): Promise<{ readonly reaped: boolean }>;
  listUnstartedWorkflowTurns(olderThanMs: number, limit: number): Promise<readonly TurnRecord[]>;
  listStuckWorkflowTurns(
    leaseExpiredBeforeMs: number,
    limit: number,
  ): Promise<readonly TurnRecord[]>;
  countRecentRecoveries(agentId: string, windowMs: number, nowMs: number): Promise<number>;
}

export const DELIVER_RESULT_KIND = {
  HANDED_OVER: "handed_over",
  BUSY: "busy",
  AWAITED: "awaited",
  ALREADY_SETTLED: "already_settled",
  REFUSED: "refused",
} as const;

export type DeliverResult =
  | { readonly kind: typeof DELIVER_RESULT_KIND.HANDED_OVER }
  | { readonly kind: typeof DELIVER_RESULT_KIND.BUSY; readonly retryAfterMs: number }
  | { readonly kind: typeof DELIVER_RESULT_KIND.AWAITED; readonly retryAfterMs: number }
  | { readonly kind: typeof DELIVER_RESULT_KIND.ALREADY_SETTLED }
  | {
      readonly kind: typeof DELIVER_RESULT_KIND.REFUSED;
      readonly permanent: boolean;
      readonly failureKind: FailureKind;
    };

export interface AgentHost {
  deliverTurn(turnId: string): Promise<DeliverResult>;
  relaunchFreshSandbox(turnId: string, expectedAttempt: number): Promise<DeliverResult>;
  redeliverUnstarted(turnId: string, expectedAttempt: number): Promise<DeliverResult>;
  carryOnTurn(turnId: string, reason: CarryOnReason, note?: string): Promise<void>;
  isHostOnline(hostId: string): Promise<boolean>;
}

export const POST_TURN_POLICY = {
  SAFE: "safe",
  ONCE: "once",
} as const;

export type PostTurnPolicy = (typeof POST_TURN_POLICY)[keyof typeof POST_TURN_POLICY];

export interface PostTurnStep<Ctx = { readonly turnId: string }> {
  readonly name: string;
  readonly policy: PostTurnPolicy;
  readonly inlineFastPath?: boolean;
  run(ctx: Ctx): Promise<void>;
}

export const RECOVERY_ACTION_KIND = {
  NONE: "none",
  REDELIVER: "redeliver",
  RELAUNCH_FRESH_SANDBOX: "relaunch_fresh_sandbox",
  AWAIT_HOST: "await_host",
  CARRY_ON: "carry_on",
} as const;

export type RecoveryAction =
  | { readonly kind: typeof RECOVERY_ACTION_KIND.NONE }
  | { readonly kind: typeof RECOVERY_ACTION_KIND.REDELIVER; readonly backoffMs: number }
  | { readonly kind: typeof RECOVERY_ACTION_KIND.RELAUNCH_FRESH_SANDBOX; readonly note: string }
  | {
      readonly kind: typeof RECOVERY_ACTION_KIND.AWAIT_HOST;
      readonly hostId: string;
      readonly timeoutMs: number;
    }
  | { readonly kind: typeof RECOVERY_ACTION_KIND.CARRY_ON; readonly reason: CarryOnReason };

export interface RecoveryContext {
  readonly recentRecoveries: number;
  readonly hostOnline: boolean;
  readonly nowMs: number;
}

export interface RecoveryPolicy {
  decide(turn: TurnRecord, ctx: RecoveryContext): RecoveryAction;
}

export interface StartOutbox<Tx = unknown> {
  armStart(tx: Tx, token: string, kind: WorkflowKind, turnId: string): Promise<void>;
  disarmStart(token: string): Promise<void>;
}

export interface BackstopSweep {
  readonly started: number;
  readonly reaped: number;
  readonly failed: number;
}

export interface BackstopSweeper {
  sweep(nowMs: number): Promise<BackstopSweep>;
}

export interface WorkflowEngine {
  startTurnRun(turnId: string, token: string): Promise<boolean>;
  startTurnSettled(turnId: string, token: string): Promise<boolean>;
  resumeTurnSettled(turnId: string): Promise<void>;
  resumeHostBack(hostId: string): Promise<void>;
}

export const startToken = (kind: WorkflowKind, turnId: string): string =>
  kind === WORKFLOW_KIND.TURN_RUN ? `turn-run:${turnId}` : `turn-settled:${turnId}`;

export const hookToken = {
  turnSettled: (turnId: string): string => `turn-settled:${turnId}`,
  hostBack: (hostId: string): string => `host-back:${hostId}`,
} as const;

export const isSettled = (status: TurnStatus): boolean =>
  status === TURN_STATUS.COMPLETED ||
  status === TURN_STATUS.FAILED ||
  status === TURN_STATUS.CANCELED;

export const unreachable = (value: never): never => {
  throw new Error(`durable-agent: unexpected value ${JSON.stringify(value)}`);
};
