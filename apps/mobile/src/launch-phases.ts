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
  ROWS_DRAWN: "rowsDrawn",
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
  TASK_LIST_FIRST: "taskListFirst",
  TASK_LIST_LANDED: "taskListLanded",
} as const;

export type LaunchPhase = (typeof LAUNCH_PHASE)[keyof typeof LAUNCH_PHASE];

let stood: { readonly ms: number | undefined } | undefined;

const reached = new Map<LaunchPhase, number | undefined>();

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
  reached.delete(LAUNCH_PHASE.ACCOUNT);
  reached.delete(LAUNCH_PHASE.LOCAL);
  reached.delete(LAUNCH_PHASE.STARTED);
  reached.delete(LAUNCH_PHASE.COMMITTED);
  reached.delete(LAUNCH_PHASE.ROWS_DRAWN);
  reached.delete(LAUNCH_PHASE.INBOX);
  reached.delete(LAUNCH_PHASE.KEPT);
  reached.delete(LAUNCH_PHASE.KEPT_TOLD);
  reached.delete(LAUNCH_PHASE.KEPT_ROWS);
  reached.delete(LAUNCH_PHASE.INBOX_SENT);
  reached.delete(LAUNCH_PHASE.INBOX_ANSWERED);
  reached.delete(LAUNCH_PHASE.GATE_ACCESS);
  reached.delete(LAUNCH_PHASE.GATE_TASKS);
  reached.delete(LAUNCH_PHASE.GATE_WORKSPACES);
  reached.delete(LAUNCH_PHASE.GATE_AGENTS);
  reached.delete(LAUNCH_PHASE.GATE_OPEN);
  reached.delete(LAUNCH_PHASE.TASK_LIST_FIRST);
  reached.delete(LAUNCH_PHASE.TASK_LIST_LANDED);
}

export function noteDelivered(): void {
  delivered += 1;
}

export function launchDelivered(): number {
  return delivered;
}

const hearers = new Set<() => void>();

export function noteLaunchPhase(phase: LaunchPhase): void {
  if (reached.has(phase)) return;
  reached.set(phase, sinceLaunch());

  for (const heard of hearers) heard();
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

export function launchPhaseMs(phase: LaunchPhase): number | undefined {
  return reached.get(phase);
}

export function noteHostStood(): void {
  stood = { ms: sinceLaunch() };
}

export function launchStood(): typeof stood {
  return stood;
}
