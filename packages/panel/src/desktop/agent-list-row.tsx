import { continuedByIds } from "@repo/features/agent-continue-model";
import {
  AGENT_BOUNDS,
  type AgentPullRequest,
  type AgentSummary,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { openerOf } from "@repo/features/link-standing-model";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import {
  STARTED_STANDING,
  type StartedAgentsStanding,
  startedHeard,
  startedShown,
} from "@repo/features/task-agents-model";
import { TASK_BOUNDS, type TaskStatus } from "@repo/features/task-wire";
import { RENAME_FAILED_NOTE } from "@repo/features/tasks-model";
import { TERM } from "@repo/features/words";
import {
  isChiefOfStaff,
  isManager,
  managerChatUnread,
} from "@repo/features/workspace-managers-model";
import { selectAgentPinned } from "@repo/host/app-state-reads";
import {
  BUTTON_SIZE,
  CountFigure,
  IconButton,
  InlineEdit,
  type InlineEditHandle,
  LIST_DENSITY,
  LIST_ROW_ACTIONS,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  ListRow,
  type ListRowFold,
  type ListRowNest,
  type ListRowShortcut,
  NotDeliveredMark,
  OneLine,
  PlusIcon,
  RowHint,
  RowHintOptions,
  TASK_ROW_CELL,
  TaskRow,
  type TaskRowCell,
  TaskRowGlyph,
  Time,
  Tooltip,
  useDropTarget,
  VisuallyHidden,
  WorkingCount,
} from "@repo/ui";
import { REPLAY_UNMASKED, ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { type InlineRename, useInlineRename } from "@repo/ui/use-inline-rename";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";

import { useMutation } from "@tanstack/react-query";
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { TaskLeadGlyph } from "../entities/task-row-glyphs.js";
import { useMachineAsks } from "../machine-asks.js";
import { renameWrite } from "../rename-write.js";
import { failedUnderMark } from "../state-glyph.js";
import { useNamedTask, useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { RENAME_FAILED } from "../tasks/agent-model.js";
import type { AgentSubject } from "../tasks/agent-ref.js";
import { changesAddressOf, useChangesPeople } from "../tasks/changes-people.js";
import { useFailedAgents } from "../tasks/failed-lines.js";
import { DROPPED_KINDS, handDrop, handedOf } from "../tasks/handed-drops.js";
import {
  MANAGER_AGENT_WORDS,
  ManagerAgentDialog,
  type ManagerOfAgent,
} from "../tasks/manager-agent-dialog.js";
import { useChatMarkedUnread } from "../tasks/manager-chat-looks.js";
import { PullRequestCard, peopleOf } from "../tasks/pull-request-card.js";
import { PullRequestChip } from "../tasks/pull-request-chip.js";
import { RunsOnPlace } from "../tasks/runs-on.js";
import { AgentGlyph, agentEndMark } from "../tasks/tab-look.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useAgentPinWrite } from "../tasks/use-pin-writes.js";
import { useTaskUnread } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectFixtureStaged, selectSignedIn, useAppStateSlice } from "../use-app-state.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { type MenuEntry, rowMenu } from "./action-menu.js";
import { agentRowMenuGroups, FACE_IN, rowDoors, useAgentActions } from "./agent-actions.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { useRowPlace, withRowMoves } from "./row-moves.js";
import { moveToSectionEntry, type SectionDialogs, useSectionDialogs } from "./section-dialogs.js";
import { useFocusedRowKeys } from "./task-actions.js";
import { SIDEBAR_ROW_TIME } from "./task-card.js";
import { WaitingCount } from "./task-row-parts.js";
import { type ChosenRows, chosenRowMenu } from "./tasks-selection.js";

export const AGENT_ROW_LOOK = {
  LIST: "list",
  SIDEBAR: "sidebar",
} as const;

export type AgentRowLook = (typeof AGENT_ROW_LOOK)[keyof typeof AGENT_ROW_LOOK];

export const AGENT_ROW_CELLS = [
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.REPOSITORY,
  TASK_ROW_CELL.WAITING,
  TASK_ROW_CELL.SUB_TASKS,
  TASK_ROW_CELL.PULL_REQUESTS,
  TASK_ROW_CELL.AGENTS,
  TASK_ROW_CELL.UPDATED,
] as const satisfies readonly TaskRowCell[];

const AGENT_THING = "Agent";

interface AgentRowTask {
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly rename: InlineRename;
}

function placeable(agent: AgentSummary): boolean {
  return agent.archivedAt === undefined && !isChiefOfStaff(agent);
}

function pinEntries(
  agent: AgentSummary,
  pinned: boolean,
  onPin: (agentId: string, pinned: boolean) => void,
  subject: Parameters<typeof commandAction>[2],
): MenuEntry[] {
  if (!placeable(agent)) return [];
  const command = pinned ? PANEL_COMMAND.UNPIN_AGENT : PANEL_COMMAND.PIN_AGENT;

  return [commandAction(command, () => onPin(agent.id, !pinned), subject)];
}

function sectionEntry(
  agent: AgentSummary & Partial<Pick<ListedAgent, "workspaceId">>,
  pinned: boolean,
  sections: { readonly dialogs: SectionDialogs; readonly name: string },
): MenuEntry | undefined {
  const { workspaceId } = agent;

  if (workspaceId === undefined || !placeable(agent) || pinned) return undefined;

  return moveToSectionEntry({ agentId: agent.id }, workspaceId, sections.dialogs, sections.name);
}

export function AgentListRow({
  agent,
  agents,
  shown,
  subject,
  at,
  card,
  pullRequest,
  waits = 0,
  chosen,
  place,
  more,
  settled = false,
  current = false,
  runsOn = true,
  depth,
  nest,
  fold,
  work,
  started,
  failureShownBelow = false,
  look = AGENT_ROW_LOOK.LIST,
  shortcut,
  pullRequestUnmasked,
  task,
  taskCount,
  onPress,
  onOpenPullRequest,
}: {
  agent: AgentSummary & Partial<Pick<ListedAgent, "workspaceId" | "repository">>;
  agents: AgentsControl;
  shown: boolean;
  subject: AgentSubject;
  at: number;
  card: ReactNode | undefined;
  pullRequest: AgentPullRequest | undefined;
  waits?: number | undefined;
  chosen: ChosenRows | undefined;
  place?: VirtualRowPlace | undefined;
  more?: boolean | undefined;
  settled?: boolean | undefined;
  current?: boolean | undefined;
  runsOn?: boolean | undefined;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  fold?: ListRowFold | undefined;
  work?: readonly MenuEntry[] | undefined;
  started?: StartedAgentsStanding | undefined;
  failureShownBelow?: boolean | undefined;
  look?: AgentRowLook | undefined;
  shortcut?: ListRowShortcut | undefined;
  pullRequestUnmasked?: boolean | undefined;
  task?: AgentRowTask | undefined;
  taskCount?: number | undefined;
  onPress: () => void;
  onOpenPullRequest: () => void;
}): React.JSX.Element {
  const { models, macs } = agents;
  const changesPeople = useChangesPeople(changesAddressOf(pullRequest?.url));
  const people = pullRequest === undefined ? undefined : peopleOf(changesPeople, pullRequest);
  const name = task?.name ?? subject.name;

  const actions = useAgentActions(agent, agents, {
    label: name,
    shown,
    terminals: {},
    faceIn: FACE_IN.EDITOR,
  });

  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const markedUnread = useChatMarkedUnread(agent.id);

  const sidebarTask = useTaskListRow(
    useTaskListCollections().tasks,
    look === AGENT_ROW_LOOK.SIDEBAR && !isManager(agent) ? (agent.taskId ?? undefined) : undefined,
  );

  const taskUnread = useTaskUnread(sidebarTask, staged);

  const selectPinned = useMemo(() => selectAgentPinned(agent.id), [agent.id]);
  const pinned = useAppStateSlice(selectPinned) === true;
  const onPin = useAgentPinWrite();
  const signedIn = useAppStateSlice(selectSignedIn) !== undefined;
  const sections = useSectionDialogs({ signedIn }, shown);
  const rowPlace = useRowPlace();

  const asked = machineAsksByAgent(useMachineAsks()).get(agent.id) ?? 0;
  const sendFailed = useFailedAgents().includes(agent.id) && !current;
  const press = useRef<HTMLButtonElement | null>(null);
  const item = useRef<HTMLElement | null>(null);
  const rename = task?.rename ?? actions.rename;
  const editing = rename?.editing === true;
  const endedByKey = useRefocusAfterEdit(editing, press);

  const holdPress = useCallback((held: HTMLElement | null) => {
    press.current = held instanceof HTMLButtonElement ? held : null;
    item.current = held?.parentElement ?? null;
  }, []);

  const rowSubject = useFocusedRowKeys(
    item,
    actions.subject,
    undefined,
    placeable(agent) ? () => onPin(agent.id, !pinned) : undefined,
  );

  const menuSubject = look === AGENT_ROW_LOOK.SIDEBAR ? rowSubject : actions.subject;

  const takesDrops =
    !editing &&
    (isManager(agent) || continuedByIds(agent, agents.agents, agents.archived).length === 0);

  const dropTarget = useDropTarget(
    (dropped) => {
      if (handDrop(agent.id, handedOf(dropped))) onPress();
    },
    { takes: DROPPED_KINDS, open: takesDrops },
  );

  const drop = takesDrops ? { over: dropTarget.over, ...dropTarget.target } : undefined;

  const { face } = actions;
  const [startingAgent, setStartingAgent] = useState(false);
  const demo = useInDemo();

  const startsAgents: ManagerOfAgent | undefined =
    look === AGENT_ROW_LOOK.SIDEBAR && isManager(agent) && agent.workspaceId !== undefined
      ? {
          id: agent.id,
          ...(agent.face === undefined ? undefined : { face: agent.face }),
          workspaceId: agent.workspaceId,
          repository: agent.repository ?? null,
        }
      : undefined;

  const edit = useRef<InlineEditHandle | null>(null);
  const well = useRef<HTMLButtonElement | null>(null);
  const [within] = useState<readonly RefObject<HTMLElement | null>[]>(() => [well]);

  const agentGlyph = (
    <AgentGlyph agent={agent} showsManagerWork={look === AGENT_ROW_LOOK.SIDEBAR} />
  );

  const glyph =
    task !== undefined ? (
      <TaskLeadGlyph status={task.status} />
    ) : editing && face !== undefined ? (
      <RecentManagerFaceWell
        ref={well}
        face={agent.face}
        open={face.picking}
        onOpenChange={(open, away) => {
          face.onPicking(open);

          if (away) edit.current?.leave();
        }}
        onChange={face.onPick}
        size={BUTTON_SIZE.COMPACT}
        finalFocus={() => edit.current?.field()}
      />
    ) : (
      agentGlyph
    );

  const waiting = <WaitingCount count={waits + asked} />;

  const working =
    started === undefined ? null : (
      <WorkingCount
        count={started.working}
        words={startedShown(started.working, STARTED_STANDING.WORKING)}
        label={startedHeard(started.working, STARTED_STANDING.WORKING)}
      />
    );

  const pullRequestChip =
    pullRequest === undefined ? null : (
      <ReplayMask>
        <PullRequestChip
          pullRequest={pullRequest}
          numbered={look !== AGENT_ROW_LOOK.SIDEBAR}
          unmasked={pullRequestUnmasked}
          card={
            <PullRequestCard
              pullRequest={pullRequest}
              place={{ taskId: agent.taskId }}
              lines={pullRequest}
              opener={people?.author ?? openerOf(pullRequest)}
              agent={{ subject, models, onOpen: onPress }}
              reviewers={people?.reviewers}
            />
          }
          onOpen={onOpenPullRequest}
        />
      </ReplayMask>
    );

  const notDelivered = sendFailed ? <NotDeliveredMark /> : null;

  const runsOnMark = runsOn ? <RunsOnPlace agent={agent} devices={macs} /> : null;

  const endMark =
    (failureShownBelow ? undefined : agentEndMark(agent, true)) ??
    (started === undefined || started.failed === 0 || fold?.open === true
      ? null
      : failedUnderMark(startedHeard(started.failed, STARTED_STANDING.FAILED)));

  const editor = editing ? (
    <InlineEdit
      value={rename.asked ?? name}
      label={task === undefined ? "Agent name" : "Task name"}
      maxLength={task === undefined ? AGENT_BOUNDS.MAX_TITLE_CHARS : TASK_BOUNDS.MAX_NAME_CHARS}
      editing
      holding={face?.picking === true}
      within={within}
      ref={edit}
      onEnd={(end) => {
        endedByKey(end.byKey);
        rename.end(end.value);
      }}
    />
  ) : undefined;

  const note =
    rename?.refused === true
      ? task === undefined
        ? RENAME_FAILED
        : RENAME_FAILED_NOTE
      : undefined;

  const doors =
    task === undefined ? actions.doors : { ...actions.doors, onRename: task.rename.begin };

  const menu = editing
    ? undefined
    : chosen !== undefined
      ? chosenRowMenu(AGENT_THING, chosen, shown)
      : rowMenu(
          AGENT_THING,
          withRowMoves(
            agentRowMenuGroups(rowDoors(doors), {
              subject: menuSubject,
              pin: pinEntries(agent, pinned, onPin, menuSubject),
              section: sectionEntry(agent, pinned, { dialogs: sections, name }),
              work,
            }),
            rowPlace,
          ),
          shown,
          true,
        );

  const unread = taskUnread ?? (!staged && (!current || markedUnread) && managerChatUnread(agent));

  const hint = card === undefined || editing ? undefined : { Hint: RowHint, label: name };

  const row =
    look === AGENT_ROW_LOOK.SIDEBAR ? (
      <>
        <ListRow
          ref={holdPress}
          density={LIST_DENSITY.DENSE}
          ink={LIST_ROW_INK.SIDEBAR}
          leading={glyph}
          leadingControl={editing && face !== undefined}
          title={
            editor ?? (
              <OneLine words={name}>
                <ReplayMask>{name}</ReplayMask>
              </OneLine>
            )
          }
          description={note === undefined ? undefined : <span>{note}</span>}
          metaPresses
          meta={
            editing ? null : (
              <span className={SIDEBAR_ROW_TIME} {...REPLAY_UNMASKED}>
                {waiting}
                {working}
                {pullRequestChip}
                {notDelivered}
                <ReplayMask>
                  {task === undefined ? null : <TaskRowGlyph>{agentGlyph}</TaskRowGlyph>}
                  {runsOnMark}
                  {endMark}
                </ReplayMask>
                {taskCount === undefined ? (
                  <Time at={at} hint={false} />
                ) : (
                  <span>
                    <CountFigure value={taskCount} />
                    <VisuallyHidden>
                      {" "}
                      {taskCount === 1 ? TERM.TASK.one : TERM.TASK.many}
                    </VisuallyHidden>
                  </span>
                )}
              </span>
            )
          }
          current={current ? LIST_ROW_CURRENT.PAGE : undefined}
          unread={unread}
          muted={settled}
          hint={hint}
          onPress={editing ? undefined : onPress}
          shortcut={shortcut}
          actionsAt={LIST_ROW_ACTIONS.HOVER}
          actions={
            startsAgents === undefined || editing ? undefined : (
              <Tooltip label={MANAGER_AGENT_WORDS.NEW(name)}>
                <IconButton
                  icon={<PlusIcon />}
                  label={MANAGER_AGENT_WORDS.NEW(name)}
                  size={BUTTON_SIZE.COMPACT}
                  onClick={() => (demo ? inviteFromDemo() : setStartingAgent(true))}
                />
              </Tooltip>
            )
          }
          menu={menu}
          more={more}
          place={place}
          depth={depth}
          nest={nest}
          lineage
          fold={fold}
          drop={drop}
        />
        {actions.dialog}
        {startsAgents === undefined ? null : (
          <ManagerAgentDialog
            manager={startsAgents}
            name={name}
            agents={agents}
            open={startingAgent}
            onClose={() => setStartingAgent(false)}
          />
        )}
        {sections.dialog}
      </>
    ) : (
      <TaskRow
        taskId={agent.id}
        name={name}
        cells={AGENT_ROW_CELLS}
        content={{
          [TASK_ROW_CELL.STATUS]: (
            <ReplayUnmask>
              <TaskRowGlyph>{glyph}</TaskRowGlyph>
            </ReplayUnmask>
          ),
          [TASK_ROW_CELL.WAITING]:
            waits + asked === 0 ? null : <ReplayUnmask>{waiting}</ReplayUnmask>,
          [TASK_ROW_CELL.SUB_TASKS]:
            started === undefined || started.working === 0 ? null : (
              <ReplayUnmask>{working}</ReplayUnmask>
            ),
          [TASK_ROW_CELL.PULL_REQUESTS]: pullRequestChip,
          [TASK_ROW_CELL.AGENTS]: (
            <>
              {notDelivered}
              <ReplayMask>
                {runsOnMark}
                {endMark}
              </ReplayMask>
            </>
          ),
          [TASK_ROW_CELL.UPDATED]: (
            <ReplayUnmask>
              <Time at={at} hint={false} />
            </ReplayUnmask>
          ),
        }}
        editor={editor}
        note={note}
        menu={menu}
        more={more}
        settled={settled}
        unread={unread}
        current={current}
        hint={hint}
        onOpen={onPress}
        pressRef={press}
        place={place}
        depth={depth}
        nest={nest}
        fold={fold}
        drop={drop}
      >
        {actions.dialog}
        {sections.dialog}
      </TaskRow>
    );

  return card === undefined ? row : <RowHintOptions card={card}>{row}</RowHintOptions>;
}

type NamedRowProps = Omit<ComponentProps<typeof AgentListRow>, "task" | "taskCount"> & {
  tasks: Pick<TasksControl, "typedNames" | "typedNamesNow">;
};

function TaskAgentListRow({
  tasks,
  taskId,
  ...row
}: NamedRowProps & { taskId: string }): React.JSX.Element {
  const task = useNamedTask(taskId, tasks.typedNames);
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(taskId, renameWrite(renaming, TASK_RENAME_TERMS));

  return (
    <AgentListRow
      {...row}
      task={task === undefined ? undefined : { name: task.name, status: task.status, rename }}
    />
  );
}

export function SidebarAgentListRow({
  tasks,
  namedByTask,
  ...row
}: NamedRowProps & { namedByTask: string | undefined }): React.JSX.Element {
  return namedByTask === undefined ? (
    <AgentListRow {...row} />
  ) : (
    <TaskAgentListRow {...row} tasks={tasks} taskId={namedByTask} />
  );
}
