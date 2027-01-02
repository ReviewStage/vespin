import { type LinkDestination, taskLinkStep } from "@repo/features/link-grammar";
import type { ManagerView } from "@repo/features/manager-overview-model";
import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import { type StripTab, sameTab } from "@repo/ui/tab-strip-model";
import { isOverviewTab, type PushedPullRequestView } from "../tasks/task-tab-model.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";

export type SideStep = SidePanelTab | null | undefined;

export interface PanelStep {
  readonly open: boolean;
  readonly tab: SidePanelTab | undefined;
  readonly pushed?: PushedPullRequestView | undefined;
  readonly file?: string | undefined;
}

export interface ThreadsStep {
  readonly agentId: string;
  readonly itemId: string | undefined;
}

export interface ManagerStep {
  readonly view: ManagerView;
  readonly threads: ThreadsStep | undefined;
}

export interface StepShown {
  readonly panel?: PanelStep | undefined;
  readonly column?: MainTab | undefined;
  readonly threads?: ThreadsStep | undefined;
  readonly side?: SideStep;
  readonly manager?: ManagerStep | undefined;
}

export interface TaskStep extends StepShown {
  readonly taskId: string;
}

interface LinkSide {
  readonly tab: SidePanelTab;
  readonly link: LinkDestination | undefined;
}

export interface LinkStep {
  readonly taskId: string;
  readonly column?: MainTab | undefined;
  readonly side?: LinkSide | undefined;
}

export const STEP_WITHIN = {
  VISIT: "visit",
  SETTLE: "settle",
  SAME: "same",
} as const;

export type StepWithin = (typeof STEP_WITHIN)[keyof typeof STEP_WITHIN];

export interface StepLed {
  readonly opened: boolean;
}

export function openPanelTab(panel: PanelStep | undefined): SidePanelTab | undefined {
  return panel?.open === true ? panel.tab : undefined;
}

const FILE_STEP = "file";

function subStepOf(
  shown: StepShown,
): boolean | PushedPullRequestView | typeof FILE_STEP | undefined {
  const { panel } = shown;

  if (panel?.open !== true) return panel?.open;

  return panel.file === undefined ? (panel.pushed ?? true) : FILE_STEP;
}

function sameFile(one: StepShown, other: StepShown): boolean {
  return (
    one.panel === undefined || other.panel === undefined || one.panel.file === other.panel.file
  );
}

function sameOrUnknownTab(one: StripTab | undefined, other: StripTab | undefined): boolean {
  return one === undefined || other === undefined || sameTab(one, other);
}

function sameTabOrNone(one: StripTab | undefined, other: StripTab | undefined): boolean {
  return one === undefined || other === undefined ? one === other : sameTab(one, other);
}

function sameSide(one: SideStep, other: SideStep): boolean {
  return one == null || other == null ? one === other : sameTab(one, other);
}

function sideOf(shown: StepShown): SideStep {
  return shown.panel === undefined ? shown.side : openPanelTab(shown.panel);
}

function sameShownSide(one: StepShown, other: StepShown): boolean {
  const mine = sideOf(one);
  const theirs = sideOf(other);

  return mine === undefined || theirs === undefined || sameSide(mine, theirs);
}

function sameChosen(one: StepShown, other: StepShown): boolean {
  return sameOrUnknownTab(one.column, other.column);
}

function sameThreadsOrNone(one: ThreadsStep | undefined, other: ThreadsStep | undefined): boolean {
  return one === undefined || other === undefined
    ? one === other
    : one.agentId === other.agentId && one.itemId === other.itemId;
}

function sameManagerStep(one: ManagerStep, other: ManagerStep): boolean {
  return one.view === other.view && sameThreadsOrNone(one.threads, other.threads);
}

function sameManager(one: StepShown, other: StepShown): boolean {
  return (
    one.manager === undefined ||
    other.manager === undefined ||
    sameManagerStep(one.manager, other.manager)
  );
}

function sameManagerOrNone(one: StepShown, other: StepShown): boolean {
  return one.manager === undefined || other.manager === undefined
    ? one.manager === other.manager
    : sameManagerStep(one.manager, other.manager);
}

function sameThreads(one: StepShown, other: StepShown): boolean {
  return (
    one.column === undefined ||
    other.column === undefined ||
    sameThreadsOrNone(one.threads, other.threads)
  );
}

function opensWithin(standing: StepShown, next: StepShown): boolean {
  if (!sameManager(standing, next)) return true;

  if (standing.column === undefined || next.column === undefined) return false;

  if (!sameTab(standing.column, next.column)) {
    const wide = next.panel === undefined;
    const description = wide ? next.column : standing.column;
    const agent = wide ? standing.column : next.column;

    return isOverviewTab(description) && !isOverviewTab(agent);
  }

  return next.threads?.itemId !== undefined && !sameThreadsOrNone(standing.threads, next.threads);
}

function sameSubStep(one: StepShown, other: StepShown): boolean {
  const mine = subStepOf(one);
  const theirs = subStepOf(other);

  return mine === undefined || theirs === undefined || mine === theirs;
}

export function sameStepShown(one: StepShown, other: StepShown): boolean {
  return (
    sameSubStep(one, other) &&
    sameFile(one, other) &&
    sameChosen(one, other) &&
    sameThreads(one, other) &&
    sameShownSide(one, other) &&
    sameManager(one, other)
  );
}

export function stoodAlike(one: StepShown, other: StepShown): boolean {
  if (subStepOf(one) !== subStepOf(other) || !sameFile(one, other)) return false;
  const panelTab = sameTabOrNone(one.panel?.tab, other.panel?.tab);

  return (
    panelTab &&
    sameTabOrNone(one.column, other.column) &&
    sameThreadsOrNone(one.threads, other.threads) &&
    sameSide(one.side, other.side) &&
    sameManagerOrNone(one, other)
  );
}

export function stepWithin(standing: StepShown, next: StepShown, led: StepLed): StepWithin {
  if (!sameSubStep(standing, next)) return STEP_WITHIN.VISIT;

  if (sameStepShown(standing, next)) return STEP_WITHIN.SAME;
  const opened = led.opened && !sameShownSide(standing, next);

  return opensWithin(standing, next) || opened ? STEP_WITHIN.VISIT : STEP_WITHIN.SETTLE;
}

export interface TaskAt {
  readonly workspace: string;
  readonly task: string;
}

export interface TaskAddressed {
  readonly id: string;
  readonly number?: number | undefined;
  readonly workspaceId: string;
}

type WorkspaceAddressed = Pick<Workspace, "id" | "slug" | "formerSlugs">;

const NUMBER_STEP = /^\d+$/u;

export function taskOfAt(
  at: TaskAt,
  tasks: readonly TaskAddressed[],
  workspaces: readonly WorkspaceAddressed[],
): string | undefined {
  const home = workspaceOfSlug(workspaces, at.workspace);
  const named = home !== undefined || workspaces.length === 0;

  const found = tasks.find(
    (task) =>
      task.id === at.task ||
      (named &&
        taskLinkStep(task) === at.task &&
        (home === undefined || task.workspaceId === home.id)),
  );

  if (found !== undefined) return found.id;

  return NUMBER_STEP.test(at.task) ? undefined : at.task;
}

export function taskAtOf(
  taskId: string,
  tasks: readonly TaskAddressed[],
  workspaces: readonly WorkspaceAddressed[],
  listed: WorkspaceAddressed | undefined,
  standingIn: string | undefined,
): TaskAt | undefined {
  const task = tasks.find((each) => each.id === taskId);

  if (task === undefined && NUMBER_STEP.test(taskId)) return undefined;

  const home =
    task === undefined ? listed : workspaces.find((each) => each.id === task.workspaceId);

  const workspace = home?.slug ?? home?.id ?? task?.workspaceId ?? standingIn;

  if (workspace === undefined) return undefined;

  return { workspace, task: task === undefined ? taskId : taskLinkStep(task) };
}
