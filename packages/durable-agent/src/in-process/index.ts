import { hookToken, WORKFLOW_KIND, type WorkflowEngine, type WorkflowKind } from "../types.js";

export interface InProcessRun {
  readonly kind: WorkflowKind;
  readonly turnId: string;
  readonly token: string;
  waitForHook(token: string): Promise<void>;
}

export interface InProcessEngineOptions {
  readonly runTurn: (run: InProcessRun) => Promise<void>;
  readonly runTurnSettled: (run: InProcessRun) => Promise<void>;
  readonly onError?: (run: InProcessRun, error: Error) => void;
}

export interface InProcessWorkflowEngine extends WorkflowEngine {
  idle(): Promise<void>;
  running(): readonly string[];
}

class Hooks {
  readonly pending = new Set<string>();
  readonly waiters = new Map<string, (() => void)[]>();

  wait(token: string): Promise<void> {
    if (this.pending.delete(token)) return Promise.resolve();

    return new Promise((resolve) => {
      this.waiters.set(token, [...(this.waiters.get(token) ?? []), resolve]);
    });
  }

  resume(token: string): void {
    const waiting = this.waiters.get(token);

    if (waiting === undefined) {
      this.pending.add(token);

      return;
    }

    this.waiters.delete(token);

    for (const resolve of waiting) resolve();
  }
}

class Runs {
  readonly tokens = new Set<string>();
  readonly active = new Map<string, Promise<void>>();
  readonly hooks = new Hooks();

  constructor(readonly options: InProcessEngineOptions) {}

  start(kind: WorkflowKind, turnId: string, token: string): boolean {
    if (this.tokens.has(token)) return false;
    this.tokens.add(token);
    const run: InProcessRun = { kind, turnId, token, waitForHook: (hook) => this.hooks.wait(hook) };
    const settled = this.execute(run);
    this.active.set(token, settled);
    void settled.finally(() => {
      if (this.active.get(token) === settled) this.active.delete(token);
    });

    return true;
  }

  async execute(run: InProcessRun): Promise<void> {
    await Promise.resolve();

    try {
      await (run.kind === WORKFLOW_KIND.TURN_RUN
        ? this.options.runTurn(run)
        : this.options.runTurnSettled(run));
    } catch (caught) {
      this.tokens.delete(run.token);
      this.options.onError?.(run, caught instanceof Error ? caught : new Error(String(caught)));
    }
  }

  async idle(): Promise<void> {
    while (this.active.size > 0) await Promise.all(this.active.values());
  }
}

export const createInProcessEngine = (options: InProcessEngineOptions): InProcessWorkflowEngine => {
  const runs = new Runs(options);

  return {
    startTurnRun: async (turnId, token) => runs.start(WORKFLOW_KIND.TURN_RUN, turnId, token),
    startTurnSettled: async (turnId, token) =>
      runs.start(WORKFLOW_KIND.TURN_SETTLED, turnId, token),
    resumeTurnSettled: async (turnId) => runs.hooks.resume(hookToken.turnSettled(turnId)),
    resumeHostBack: async (hostId) => runs.hooks.resume(hookToken.hostBack(hostId)),
    idle: () => runs.idle(),
    running: () => [...runs.active.keys()],
  };
};
