import { PRODUCT_TASK_AFTER } from "@repo/features/analytics";
import { noteTaskStep } from "./task-steps.js";

interface StartupPerformance {
  readonly rnStartupTiming?: { readonly startTime?: number | null };
}

export const LAUNCH_PHASE = {
  EVALUATED: "evaluated",
  ACCOUNT: "account",
  LOCAL: "local",
  STARTED: "started",
  SCREENS: "screens",
  COMMITTED: "committed",
  FIRST_FRAME: "firstFrame",
  ROWS_DRAWN: "rowsDrawn",
  FRONT_FAILED: "frontFailed",
  KEPT: "kept",
  KEPT_TOLD: "keptTold",
  KEPT_ROWS: "keptRows",
  INBOX_SENT: "inboxSent",
  INBOX_ANSWERED: "inboxAnswered",
  GATE_ACCESS: "gateAccess",
  GATE_TASKS: "gateTasks",
  GATE_WORKSPACES: "gateWorkspaces",
  GATE_AGENTS: "gateAgents",
  GATE_OPEN: "gateOpen",
  INBOX: "inbox",
} as const;

export type LaunchPhase = (typeof LAUNCH_PHASE)[keyof typeof LAUNCH_PHASE];

const PREWARMED_NATIVE_MS = 20_000;

let stood: { readonly ms: number | undefined } | undefined;

const reached = new Map<LaunchPhase, number | undefined>();

const PROCESS_PHASES: ReadonlySet<LaunchPhase> = new Set([
  LAUNCH_PHASE.EVALUATED,
  LAUNCH_PHASE.SCREENS,
  LAUNCH_PHASE.FIRST_FRAME,
]);

let delivered = 0;

export function sinceLaunch(): number | undefined {
  try {
    // SAFETY: React Native's `performance` holds `rnStartupTiming` (react-native/src/private/webapis/performance/Performance.js); every member is read as optional.
    const start = (performance as Performance & StartupPerformance).rnStartupTiming?.startTime;

    return start === null || start === undefined ? undefined : performance.now() - start;
  } catch {
    return undefined;
  }
}

export function noteHostStarting(): void {
  stood = undefined;
  delivered = 0;

  for (const phase of reached.keys()) if (!PROCESS_PHASES.has(phase)) reached.delete(phase);
}

export function noteDelivered(): void {
  delivered += 1;
  noteTaskStep(PRODUCT_TASK_AFTER.DELIVERY, performance.now());
}

export function launchDelivered(): number {
  return delivered;
}

const hearers = new Set<() => void>();

export function noteLaunchPhaseAt(phase: LaunchPhase, ms: number | undefined): void {
  if (reached.has(phase)) return;
  reached.set(phase, ms);

  for (const heard of hearers) heard();
}

export function noteLaunchPhase(phase: LaunchPhase): void {
  noteLaunchPhaseAt(phase, sinceLaunch());
}

export function hearLaunchPhases(heard: () => void): () => void {
  hearers.add(heard);

  return () => hearers.delete(heard);
}

export function launchPhasesReached(): Readonly<Partial<Record<LaunchPhase, number | undefined>>> {
  return Object.fromEntries(reached);
}

export function launchStartedAt(): number | undefined {
  const since = sinceLaunch();

  return since === undefined ? undefined : Date.now() - since;
}

export function nativeLaunchMs(processAt: number, startedAt: number): number | undefined {
  const native = Math.max(0, startedAt - processAt);

  return native < PREWARMED_NATIVE_MS ? native : undefined;
}

export function launchPhaseNoted(phase: LaunchPhase): boolean {
  return reached.has(phase);
}

export function launchPhaseReached(phase: LaunchPhase): Promise<void> {
  if (reached.has(phase)) return Promise.resolve();

  return new Promise((resolve) => {
    const stop = hearLaunchPhases(() => {
      if (!reached.has(phase)) return;
      stop();
      resolve();
    });
  });
}

export function launchPhaseMs(phase: LaunchPhase): number | undefined {
  return reached.get(phase);
}

export function noteHostStood(): void {
  stood = { ms: sinceLaunch() };
}

export function launchStood(): typeof stood {
  return stood;
}
