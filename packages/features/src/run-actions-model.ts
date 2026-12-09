import { AGENT_MACHINE, type AgentMachineKind } from "./agent-wire.js";
import { SANDBOX_STATE, type TerminalsAnswer } from "./terminal-wire.js";
import {
  type RepositoryRunActions,
  RUN_ACTION_PLACE,
  type RunAction,
  type RunActionPlace,
} from "./workspace-sandbox-setup-wire.js";

export const RUN_ACTION_WORDS = {
  MENU: "Run actions",
  SUBMENU: "Run",
  RUNNING: "Running",
  STARTING: "Starting",
  STOPPING: "Stopping",
  RUN: (label: string) => `Run ${label}`,
  STOP: (label: string) => `Stop ${label}`,
  NOT_RUN: "That action did not run.",
  NOT_STOPPED: "That action did not stop.",
} as const;

export const SHELLS_LOOK_EVERY_MS = 5_000;

export function runActionsAsked(input: {
  readonly machine: AgentMachineKind | undefined;
  readonly repository: string | null | undefined;
}): boolean {
  return (
    input.machine !== AGENT_MACHINE.DEVICE &&
    input.repository !== null &&
    input.repository !== undefined
  );
}

export function agentShellPlace(agent: {
  readonly machine?: AgentMachineKind | undefined;
  readonly interactiveUnavailable?: true | undefined;
}): RunActionPlace | undefined {
  if (agent.interactiveUnavailable === true) return undefined;

  return agent.machine === AGENT_MACHINE.DEVICE ? RUN_ACTION_PLACE.LOCAL : RUN_ACTION_PLACE.CLOUD;
}

export function repositoryRunActions(
  lists: readonly RepositoryRunActions[] | undefined,
  repository: string | null | undefined,
): readonly RunAction[] {
  const name = (repository ?? "").toLowerCase();

  return lists?.find((each) => each.repository.toLowerCase() === name)?.actions ?? [];
}

export function runningActions(shells: TerminalsAnswer | undefined): ReadonlySet<string> {
  return new Set(
    (shells?.terminals ?? []).flatMap((shell) =>
      shell.running && shell.runAction !== undefined ? [shell.runAction] : [],
    ),
  );
}

export function sandboxStopped(shells: TerminalsAnswer | undefined): boolean {
  return shells !== undefined && shells.sandbox !== SANDBOX_STATE.RUNNING;
}

export function primaryRunAction<Offered extends { readonly action: RunAction }>(
  offered: readonly [Offered, ...Offered[]],
): Offered {
  return offered.find((each) => each.action.isDefault === true) ?? offered[0];
}

export function runActionMenuLabel(action: RunAction, runs: boolean): string {
  return runs ? RUN_ACTION_WORDS.STOP(action.label) : action.label;
}

export function runActionPressWords(action: RunAction, runs: boolean): string {
  return runs ? RUN_ACTION_WORDS.STOP(action.label) : RUN_ACTION_WORDS.RUN(action.label);
}
