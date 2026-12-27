import {
  type AgentHost,
  type CarryOnReason,
  DELIVER_RESULT_KIND,
  type DeliverResult,
  FAILURE_KIND,
  isSettled,
  type StartOutbox,
  SUPERVISOR,
  TURN_STATUS,
  type TurnRecord,
  type TurnStore,
  WORKFLOW_KIND,
  type WorkflowEngine,
  type WorkflowKind,
} from "../types.js";

export const turnRecord = (overrides: Partial<TurnRecord> = {}): TurnRecord => ({
  turnId: "turn-1",
  agentId: "agent-1",
  attempt: 1,
  status: TURN_STATUS.QUEUED,
  startedAtMs: null,
  settledAtMs: null,
  leaseUntilMs: null,
  supervisor: SUPERVISOR.WORKFLOW,
  workflowStartedAtMs: null,
  failureKind: null,
  hostId: null,
  ...overrides,
});

export class FakeClock {
  nowMs: number;
  readonly sleeps: number[] = [];

  constructor(startMs = 0) {
    this.nowMs = startMs;
  }

  now(): number {
    return this.nowMs;
  }

  advance(ms: number): number {
    this.nowMs += ms;

    return this.nowMs;
  }

  readonly sleep = async (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.advance(ms);
  };
}

export class MemoryTurnStore implements TurnStore {
  readonly turns = new Map<string, TurnRecord>();
  readonly queuedAtMs = new Map<string, number>();
  readonly recoveries: { readonly agentId: string; readonly atMs: number }[] = [];
  readonly workflowStarts: {
    readonly turnId: string;
    readonly kind: WorkflowKind;
    readonly atMs: number;
  }[] = [];

  put(turn: TurnRecord, queuedAtMs = 0): TurnRecord {
    this.turns.set(turn.turnId, turn);
    this.queuedAtMs.set(turn.turnId, queuedAtMs);

    return turn;
  }

  get(turnId: string): TurnRecord {
    const turn = this.turns.get(turnId);

    if (turn === undefined) throw new Error(`MemoryTurnStore: no turn ${turnId}`);

    return turn;
  }

  update(turnId: string, patch: Partial<TurnRecord>): TurnRecord {
    const next = { ...this.get(turnId), ...patch, turnId };
    this.turns.set(turnId, next);

    return next;
  }

  recordRecovery(agentId: string, atMs: number): void {
    this.recoveries.push({ agentId, atMs });
  }

  async readTurn(turnId: string): Promise<TurnRecord | null> {
    return this.turns.get(turnId) ?? null;
  }

  async markWorkflowStarted(turnId: string, kind: WorkflowKind, atMs: number): Promise<void> {
    this.workflowStarts.push({ turnId, kind, atMs });
    const turn = this.turns.get(turnId);

    if (turn === undefined || turn.workflowStartedAtMs !== null) return;
    this.update(turnId, { workflowStartedAtMs: atMs });
  }

  async reapLapsedTurn(
    turnId: string,
    expectedAttempt: number,
    nowMs: number,
  ): Promise<{ readonly reaped: boolean }> {
    const turn = this.turns.get(turnId);

    const lapsed =
      turn !== undefined &&
      turn.attempt === expectedAttempt &&
      !isSettled(turn.status) &&
      turn.leaseUntilMs !== null &&
      turn.leaseUntilMs <= nowMs;

    if (!lapsed) return { reaped: false };
    this.update(turnId, {
      status: TURN_STATUS.FAILED,
      failureKind: FAILURE_KIND.LAPSED,
      settledAtMs: nowMs,
      leaseUntilMs: null,
    });

    return { reaped: true };
  }

  async listUnstartedWorkflowTurns(
    olderThanMs: number,
    limit: number,
  ): Promise<readonly TurnRecord[]> {
    return [...this.turns.values()]
      .filter(
        (turn) =>
          turn.supervisor === SUPERVISOR.WORKFLOW &&
          turn.workflowStartedAtMs === null &&
          (this.queuedAtMs.get(turn.turnId) ?? 0) <= olderThanMs,
      )
      .slice(0, limit);
  }

  async listStuckWorkflowTurns(
    leaseExpiredBeforeMs: number,
    limit: number,
  ): Promise<readonly TurnRecord[]> {
    return [...this.turns.values()]
      .filter(
        (turn) =>
          turn.supervisor === SUPERVISOR.WORKFLOW &&
          !isSettled(turn.status) &&
          turn.leaseUntilMs !== null &&
          turn.leaseUntilMs <= leaseExpiredBeforeMs,
      )
      .slice(0, limit);
  }

  async countRecentRecoveries(agentId: string, windowMs: number, nowMs: number): Promise<number> {
    return this.recoveries.filter(
      (one) => one.agentId === agentId && one.atMs > nowMs - windowMs && one.atMs <= nowMs,
    ).length;
  }
}

export const HOST_CALL = {
  DELIVER_TURN: "deliverTurn",
  RELAUNCH_FRESH_SANDBOX: "relaunchFreshSandbox",
  REDELIVER_UNSTARTED: "redeliverUnstarted",
  CARRY_ON_TURN: "carryOnTurn",
} as const;

export type HostCall =
  | { readonly call: typeof HOST_CALL.DELIVER_TURN; readonly turnId: string }
  | {
      readonly call: typeof HOST_CALL.RELAUNCH_FRESH_SANDBOX | typeof HOST_CALL.REDELIVER_UNSTARTED;
      readonly turnId: string;
      readonly expectedAttempt: number;
    }
  | {
      readonly call: typeof HOST_CALL.CARRY_ON_TURN;
      readonly turnId: string;
      readonly reason: CarryOnReason;
      readonly note: string | undefined;
    };

export class MemoryAgentHost implements AgentHost {
  readonly calls: HostCall[] = [];
  readonly online = new Set<string>();
  readonly scripted: DeliverResult[] = [];

  script(...results: readonly DeliverResult[]): void {
    this.scripted.push(...results);
  }

  async deliverTurn(turnId: string): Promise<DeliverResult> {
    this.calls.push({ call: HOST_CALL.DELIVER_TURN, turnId });

    return this.next();
  }

  async relaunchFreshSandbox(turnId: string, expectedAttempt: number): Promise<DeliverResult> {
    this.calls.push({ call: HOST_CALL.RELAUNCH_FRESH_SANDBOX, turnId, expectedAttempt });

    return this.next();
  }

  async redeliverUnstarted(turnId: string, expectedAttempt: number): Promise<DeliverResult> {
    this.calls.push({ call: HOST_CALL.REDELIVER_UNSTARTED, turnId, expectedAttempt });

    return this.next();
  }

  async carryOnTurn(turnId: string, reason: CarryOnReason, note?: string): Promise<void> {
    this.calls.push({ call: HOST_CALL.CARRY_ON_TURN, turnId, reason, note });
  }

  async isHostOnline(hostId: string): Promise<boolean> {
    return this.online.has(hostId);
  }

  private next(): DeliverResult {
    return this.scripted.shift() ?? { kind: DELIVER_RESULT_KIND.HANDED_OVER };
  }
}

export interface ArmedStart<Tx> {
  readonly tx: Tx;
  readonly token: string;
  readonly kind: WorkflowKind;
  readonly turnId: string;
  readonly armedAtMs: number;
}

export class MemoryStartOutbox<Tx = unknown> implements StartOutbox<Tx> {
  readonly armed = new Map<string, ArmedStart<Tx>>();

  constructor(
    readonly clock: FakeClock,
    readonly dueAfterMs = 30_000,
  ) {}

  async armStart(tx: Tx, token: string, kind: WorkflowKind, turnId: string): Promise<void> {
    this.armed.set(token, { tx, token, kind, turnId, armedAtMs: this.clock.now() });
  }

  async disarmStart(token: string): Promise<void> {
    this.armed.delete(token);
  }

  async fireDue(engine: WorkflowEngine): Promise<number> {
    const due = [...this.armed.values()].filter(
      (one) => one.armedAtMs + this.dueAfterMs <= this.clock.now(),
    );

    for (const one of due) {
      if (one.kind === WORKFLOW_KIND.TURN_RUN) await engine.startTurnRun(one.turnId, one.token);
      else await engine.startTurnSettled(one.turnId, one.token);
      this.armed.delete(one.token);
    }

    return due.length;
  }
}
