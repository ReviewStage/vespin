import { sameRepository } from "@repo/wire";
import { AGENT_MACHINE, type AgentMachineKind } from "./agent-wire.js";
import { repositoryLabel } from "./task-list-model.js";
import { SANDBOX_STATE, type TerminalsAnswer } from "./terminal-wire.js";
import {
  type RepositoryRunActions,
  RUN_ACTION_PLACE,
  type RunAction,
  type RunActionPlace,
  runActionsIn,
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

export interface RunActionGroup {
  readonly repository: string;
  readonly own: boolean;
  readonly label: string | undefined;
  readonly actions: readonly [RunAction, ...RunAction[]];
}

export function runActionsBeside(
  lists: readonly RepositoryRunActions[] | undefined,
  own: string,
): boolean {
  return (lists ?? []).some((each) => !sameRepository(each.repository, own));
}

export function runActionGroups(input: {
  readonly lists: readonly RepositoryRunActions[] | undefined;
  readonly own: string;
  readonly connected: readonly string[];
  readonly place: RunActionPlace;
}): readonly RunActionGroup[] {
  const { lists = [], own, connected, place } = input;

  const ownLists = lists.filter((each) => sameRepository(each.repository, own));

  const connectedLists = lists.filter(
    (each) =>
      !ownLists.includes(each) &&
      connected.some((repository) => sameRepository(repository, each.repository)),
  );

  const groups = [...ownLists, ...connectedLists].flatMap(({ repository, actions }) => {
    const [first, ...rest] = runActionsIn(actions, place);

    return first === undefined
      ? []
      : [{ repository, own: sameRepository(repository, own), actions: [first, ...rest] as const }];
  });

  const ownAlone = groups.length === 1 && groups[0]?.own === true;

  return groups.map((group) => ({
    ...group,
    label: ownAlone ? undefined : repositoryLabel(group.repository, groups),
  }));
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
