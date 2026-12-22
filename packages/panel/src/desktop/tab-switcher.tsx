import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import { inboxWaitingAt, NEEDS_YOU, needsYouWords } from "@repo/features/inbox-list-model";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import { agentName, automationRun } from "@repo/features/model-label";
import type { PullRequestMarked } from "@repo/features/pull-request-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import { heldValue } from "@repo/host/held-read";
import { HOST_CAPABILITY } from "@repo/settings";
import { APP_COMMAND, commandForKey } from "@repo/settings/shortcuts";
import {
  createWait,
  DIALOG_SIZE,
  Dialog,
  TabCard,
  TabCards,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { Effect } from "effect";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { overlayHoldsKeyboard, useAppCommand, useOverlayHold } from "../app-commands.js";
import { StepGlyph } from "../entities/step-glyph.js";
import {
  ADMIN_WORDS,
  AUTOMATIONS_WORDS,
  DRAFTS_AND_SENT_WORDS,
  HOME_WORDS,
  INBOX_WORDS,
  SEARCH_WORDS,
  SETTINGS_WORDS,
  VERSION_HISTORY_WORDS,
} from "../history-titles.js";
import { automationsQuery, useHeld } from "../live-reads.js";
import { useMachineAsks } from "../machine-asks.js";
import { MemberDirectory } from "../member-directory.js";
import { ROUTED_PLACE, type RoutedPlace } from "../places/routed-places.js";
import { useScreenSnapshot } from "../places/screen-snapshots.js";
import type { TaskStep } from "../places/task-step.js";
import type { RecentStep, RecentSteps } from "../places/window-history.js";
import type { StepTitle } from "../places/window-steps.js";
import { useNamedTask, useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { stripTabLook } from "../tasks/strip-tab-kinds.js";
import { agentEndMark, type KindLook, tabLook } from "../tasks/tab-look.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import { useTasklessInboxGroups } from "../tasks/use-taskless-inbox-groups.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectCapability, useAppStateSlice } from "../use-app-state.js";
import { AutomationGlyph } from "./automation-agent-run.js";
import { useInboxViewCount, useTasksWaiting } from "./places-waiting.js";
import { type HeldLook, heldLook, LOOK_STRIP } from "./switcher-looks.js";
import {
  SWITCH_STEP,
  SWITCHER_LET_GO,
  type SwitcherState,
  type SwitchStep,
  switcherChose,
  switcherPressed,
  switcherShown,
  switcherTarget,
} from "./tab-switcher-model.js";
import { openPullRequests } from "./task-list-row.js";
import { WaitingCount } from "./task-row-parts.js";

const HOLD_SHOWS = "150 millis";

const SWITCH_COMMANDS = [APP_COMMAND.NEXT_RECENT_TAB, APP_COMMAND.PREVIOUS_RECENT_TAB] as const;

const STEP_OF = {
  [APP_COMMAND.NEXT_RECENT_TAB]: SWITCH_STEP.ON,
  [APP_COMMAND.PREVIOUS_RECENT_TAB]: SWITCH_STEP.BACK,
} as const satisfies Record<(typeof SWITCH_COMMANDS)[number], SwitchStep>;

const PLACE_WORDS: ReadonlyMap<RoutedPlace, string> = new Map<RoutedPlace, string>([
  [ROUTED_PLACE.HOME, HOME_WORDS],
  [ROUTED_PLACE.INBOX, INBOX_WORDS],
  [ROUTED_PLACE.BOARD, "Tasks"],
  [ROUTED_PLACE.DRAFTS, DRAFTS_AND_SENT_WORDS],
  [ROUTED_PLACE.SEARCH, SEARCH_WORDS],
  [ROUTED_PLACE.AUTOMATIONS, AUTOMATIONS_WORDS],
  [ROUTED_PLACE.SETTINGS, SETTINGS_WORDS],
  [ROUTED_PLACE.ADMIN, ADMIN_WORDS],
  [ROUTED_PLACE.VERSION_HISTORY, VERSION_HISTORY_WORDS],
]);

const SCREEN_WORDS = "Page";

const TASK_WORDS = "Task";

const PERSON_WORDS = "Profile";

const holdWait = createWait();

interface CardLook {
  readonly label: string;
  readonly labelReplayUnmasked?: boolean | undefined;
  readonly labelReplayPrivate?: boolean | undefined;
  readonly detail: string | undefined;
  readonly detailIcon?: React.JSX.Element | undefined;
  readonly endMark?: React.JSX.Element | undefined;
}

function tabWordLook(tab: SidePanelTab | MainTab, task: TaskSummary | undefined): KindLook {
  const plan = task === undefined ? undefined : { name: task.name, status: task.status };

  return tabLook(stripTabLook(tab, { plan }));
}

function automationDetail(
  agent: AgentSummary,
  workspaceId: string,
): Pick<CardLook, "detail" | "detailIcon"> {
  const name = automationRun(agent)?.name;

  return name === undefined
    ? { detail: undefined }
    : {
        detail: name,
        detailIcon: <AutomationGlyph workspaceId={workspaceId} automationId={agent.automationId} />,
      };
}

function taskLook(
  step: TaskStep,
  title: StepTitle | undefined,
  task: TaskSummary | undefined,
): CardLook {
  const { taskId } = step;
  const side = step.side ?? (step.panel?.open === true ? step.panel.tab : undefined);

  const column: HeldLook | undefined =
    step.column === undefined
      ? undefined
      : (heldLook(LOOK_STRIP.COLUMN, taskId, step.column) ?? tabWordLook(step.column, task));

  const panel =
    side === undefined
      ? undefined
      : (heldLook(LOOK_STRIP.PANEL, taskId, side) ?? tabWordLook(side, task));

  const words = [column?.label, panel?.label].filter((word) => word !== undefined);

  return {
    label: title?.label ?? TASK_WORDS,
    labelReplayUnmasked: title?.label === undefined,
    labelReplayPrivate: title?.label !== undefined,
    detail: title?.detail ?? (words.join(" · ") || undefined),
    detailIcon: column?.icon,
    endMark: column?.endMark?.type === WaitingCount ? undefined : column?.endMark,
  };
}

function agentLook(agent: ListedAgent | undefined, tasks: TasksControl): CardLook {
  if (agent === undefined) {
    return {
      label: TAB_WORDS.AGENT,
      labelReplayUnmasked: true,
      detail: undefined,
    };
  }

  return {
    label: agentName(agent, tasks.agents.models),
    ...automationDetail(agent, agent.workspaceId),
    endMark: agentEndMark(agent, false),
  };
}

function cardLook(
  step: RecentStep,
  tasks: TasksControl,
  task: TaskSummary | undefined,
  agent: ListedAgent | undefined,
): CardLook {
  const { place, title, routed, params } = step;

  if (place.task !== undefined) return taskLook(place.task, title, task);

  if (routed === ROUTED_PLACE.AGENT && params.agentId !== undefined) {
    return agentLook(agent, tasks);
  }

  if (routed === ROUTED_PLACE.PERSON && params.userId !== undefined) {
    return {
      label: title?.label ?? PERSON_WORDS,
      labelReplayUnmasked: title?.label === undefined,
      detail: title?.detail,
    };
  }

  const word = routed === undefined ? undefined : PLACE_WORDS.get(routed);

  return {
    label: title?.label ?? word ?? SCREEN_WORDS,
    labelReplayUnmasked: title?.label === undefined,
    detail: title?.detail,
  };
}

interface SwitcherWaiting {
  readonly byTask: ReadonlyMap<string, number>;
  readonly byAgent: ReadonlyMap<string, number>;
}

interface StepCardProps {
  readonly step: RecentStep;
  readonly waiting: SwitcherWaiting;
  readonly tasks: TasksControl;
  readonly here: boolean;
  readonly chosen: boolean;
  readonly onPoint: () => void;
  readonly onPick: () => void;
}

function stepWorkspace({ step, tasks }: StepCardProps): Workspace | undefined {
  const { workspace } = step.params;

  return workspace === undefined ? undefined : workspaceOfSlug(tasks.workspaces, workspace);
}

function InboxCard(props: StepCardProps): React.JSX.Element {
  const { value } = useInboxViewCount({ ...props.tasks, workspace: stepWorkspace(props) }).count;

  return <ScreenCard {...props} detail={value === 0 ? NEEDS_YOU.NONE : needsYouWords(value)} />;
}

function AutomationsCard(props: StepCardProps): React.JSX.Element {
  const listed = heldValue(
    useHeld({ ...automationsQuery(stepWorkspace(props)?.id), enabled: false }),
  );

  const on = listed?.filter((automation) => automation.enabled).length;

  return <ScreenCard {...props} detail={on === undefined ? undefined : `${on} on`} />;
}

function StepCard(props: StepCardProps): React.JSX.Element {
  const { routed, title, params } = props.step;

  if (title?.detail !== undefined) return <ScreenCard {...props} />;

  if (routed === ROUTED_PLACE.INBOX) return <InboxCard {...props} />;

  if (routed === ROUTED_PLACE.AUTOMATIONS && params.automationId === undefined) {
    return <AutomationsCard {...props} />;
  }

  return <ScreenCard {...props} />;
}

function ScreenCard({
  step,
  waiting,
  tasks,
  detail,
  here,
  chosen,
  onPoint,
  onPick,
}: StepCardProps & { readonly detail?: string | undefined }): React.JSX.Element {
  const taskId = step.place.task?.taskId;
  const task = useNamedTask(taskId, tasks.typedNames);
  const agentId = step.routed === ROUTED_PLACE.AGENT ? step.params.agentId : undefined;
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);
  const look = cardLook(step, tasks, task, tasks.agentsCarried ? agent : undefined);

  return (
    <TabCard
      icon={<StepGlyph step={step} />}
      picture={useScreenSnapshot(step.place)}
      label={look.label}
      labelReplayUnmasked={look.labelReplayUnmasked}
      labelReplayPrivate={look.labelReplayPrivate}
      detail={look.detail ?? detail}
      detailIcon={look.detailIcon}
      endMark={
        <>
          {taskId === undefined ? null : (
            <TaskMarks taskId={taskId} waiting={waiting.byTask.get(taskId) ?? 0} />
          )}
          {agentId === undefined ? null : (
            <AgentMarks agentId={agentId} waiting={waiting.byAgent.get(agentId) ?? 0} />
          )}
          {look.endMark}
        </>
      }
      here={here}
      chosen={chosen}
      pickOnPress
      onPoint={onPoint}
      onPick={onPick}
    />
  );
}

function TaskMarks({ taskId, waiting }: { taskId: string; waiting: number }): React.JSX.Element {
  const pullRequests = useTaskPullRequests(taskId);

  return (
    <LiveMarks
      waiting={waiting}
      pullRequest={openPullRequests(pullRequests)[0] ?? pullRequests.at(-1)}
    />
  );
}

function AgentMarks({ agentId, waiting }: { agentId: string; waiting: number }): React.JSX.Element {
  const { agentPullRequests } = useTaskListCollections();

  return (
    <LiveMarks
      waiting={waiting}
      pullRequest={useTaskListRow(agentPullRequests, agentId)?.pullRequest}
    />
  );
}

function LiveMarks({
  waiting,
  pullRequest,
}: {
  waiting: number;
  pullRequest: PullRequestMarked | undefined;
}): React.JSX.Element {
  return (
    <>
      <WaitingCount count={waiting} />
      {pullRequest === undefined ? null : <PullRequestMark pullRequest={pullRequest} />}
    </>
  );
}

function useAgentsWaiting(tasks: TasksControl): ReadonlyMap<string, number> {
  const now = useMinute();
  const asks = useMachineAsks();

  const { groups } = useTasklessInboxGroups(undefined, tasks.agentsCarried, tasks.agents.models);

  const me = tasks.me;

  return useMemo(() => {
    const counted = new Map(machineAsksByAgent(asks));

    for (const [agentId, count] of inboxWaitingAt(groups, me, now).waiting.get(undefined)
      ?.byAgent ?? []) {
      counted.set(agentId, (counted.get(agentId) ?? 0) + count);
    }

    return counted;
  }, [asks, groups, me, now]);
}

function SwitcherCards({
  face,
  tasks,
  onPoint,
  onPick,
}: {
  face: Extract<SwitcherState<RecentStep>, { held: true }>;
  tasks: TasksControl;
  onPoint: (at: number) => void;
  onPick: (at: number) => void;
}): React.JSX.Element {
  const waiting = { byTask: useTasksWaiting(tasks), byAgent: useAgentsWaiting(tasks) };

  return (
    <TabCards label="Recent tabs">
      {face.cards.map((screen, at) => (
        <StepCard
          key={at}
          step={screen}
          waiting={waiting}
          tasks={tasks}
          here={face.here && at === 0}
          chosen={at === face.chosen}
          onPoint={() => onPoint(at)}
          onPick={() => onPick(at)}
        />
      ))}
    </TabCards>
  );
}

function claim(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

export function TabSwitcher({
  available,
  steps,
  tasks,
}: {
  available: boolean;
  steps: RecentSteps;
  tasks: TasksControl;
}): React.JSX.Element | null {
  const desktop = useAppStateSlice(selectCapability(HOST_CAPABILITY.DESKTOP_APP)) === true;

  const answers = available && desktop;
  const [state, setState] = useState<SwitcherState<RecentStep>>(SWITCHER_LET_GO);
  const latest = useRef<SwitcherState<RecentStep>>(SWITCHER_LET_GO);
  const doors = useRef(steps);
  doors.current = steps;
  useEffect(() => () => holdWait.stop(), []);
  useOverlayHold(state.held);
  const titleId = useId();
  const [face, setFace] = useState<SwitcherState<RecentStep>>(state);

  if (state.held && state.shown && face !== state) setFace(state);

  const move = (next: SwitcherState<RecentStep>) => {
    latest.current = next;
    setState(next);
  };

  const pressedNow = (state: SwitcherState<RecentStep>, step: SwitchStep) => {
    const screens = doors.current.recent();

    return switcherPressed(state, { screens, here: screens[0]?.standing === true, step });
  };

  const press = (step: SwitchStep) => {
    const before = latest.current;
    const next = pressedNow(before, step);

    if (!next.held) return;

    if (!before.held) {
      holdWait.start(
        Effect.andThen(
          Effect.sleep(HOLD_SHOWS),
          Effect.sync(() => move(switcherShown(latest.current))),
        ),
      );
    }

    move(next);
  };

  const letGo = (going: boolean) => {
    const target = going ? switcherTarget(latest.current) : undefined;
    holdWait.stop();
    move(SWITCHER_LET_GO);

    if (target !== undefined) doors.current.onVisitStep(target.place);
  };

  const tap = (step: SwitchStep) => () => {
    if (latest.current.held || overlayHoldsKeyboard()) return;
    const target = switcherTarget(pressedNow(SWITCHER_LET_GO, step));

    if (target !== undefined) doors.current.onVisitStep(target.place);
  };

  useAppCommand(APP_COMMAND.NEXT_RECENT_TAB, answers ? tap(SWITCH_STEP.ON) : undefined);
  useAppCommand(APP_COMMAND.PREVIOUS_RECENT_TAB, answers ? tap(SWITCH_STEP.BACK) : undefined);

  const keys = useRef({ press, letGo });
  keys.current = { press, letGo };
  useEffect(() => {
    if (!answers) return undefined;

    const down = (event: KeyboardEvent) => {
      const command = commandForKey(SWITCH_COMMANDS, event);

      if (command === APP_COMMAND.NEXT_RECENT_TAB || command === APP_COMMAND.PREVIOUS_RECENT_TAB) {
        if (!latest.current.held && overlayHoldsKeyboard()) return;
        claim(event);
        keys.current.press(STEP_OF[command]);

        return;
      }

      const held = latest.current;

      if (!held.held) return;

      if (!event.ctrlKey && event.key !== "Control") {
        keys.current.letGo(true);

        return;
      }

      claim(event);

      if (event.key === "Escape") keys.current.letGo(false);
      else if (event.key === "Enter") keys.current.letGo(true);
      else if (event.key === "ArrowRight") keys.current.press(SWITCH_STEP.ON);
      else if (event.key === "ArrowLeft") keys.current.press(SWITCH_STEP.BACK);
    };

    const up = (event: KeyboardEvent) => {
      if (!latest.current.held || (event.key !== "Control" && event.ctrlKey)) return;
      claim(event);
      keys.current.letGo(true);
    };

    const moved = (event: PointerEvent) => {
      if (latest.current.held && !event.ctrlKey) keys.current.letGo(true);
    };

    const left = () => {
      if (latest.current.held) keys.current.letGo(false);
    };

    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("pointermove", moved, true);
    window.addEventListener("blur", left);

    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("pointermove", moved, true);
      window.removeEventListener("blur", left);
    };
  }, [answers]);

  if (!face.held || !face.shown) return null;

  return (
    <Dialog
      open={state.held && state.shown}
      size={DIALOG_SIZE.MEDIA}
      labelledBy={titleId}
      onDismiss={() => letGo(false)}
    >
      <VisuallyHidden id={titleId}>Recent tabs</VisuallyHidden>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <SwitcherCards
          face={face}
          tasks={tasks}
          onPoint={(at) => move(switcherChose(latest.current, at))}
          onPick={(at) => {
            move(switcherChose(latest.current, at));
            letGo(true);
          }}
        />
      </MemberDirectory>
    </Dialog>
  );
}
