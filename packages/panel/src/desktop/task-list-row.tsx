import { type AgentSummary, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { openerOf } from "@repo/features/link-standing-model";
import { TASK_AGENTS_STATUS, taskAgentsStatus } from "@repo/features/task-agents-model";
import {
  type ChildTaskCount,
  repositoryLabel,
  TASK_ORDER,
  taskFinished,
  taskTime,
} from "@repo/features/task-list-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import {
  TASK_BOUNDS,
  type TaskPullRequestLine,
  type TaskStanding,
  type TaskSummary,
} from "@repo/features/task-wire";
import { RENAME_FAILED_NOTE, type TaskNames } from "@repo/features/tasks-model";
import { statusOf } from "@repo/features/tasks-page-model";
import { taskKey } from "@repo/features/workspace-key";
import {
  ANNOUNCE,
  BLOCKED_WORDS,
  BlockedMark,
  CHIP_LOOK,
  DRAFT_WORD,
  DraftMark,
  InlineEdit,
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  ListRow,
  type ListRowFold,
  type ListRowNest,
  OneLine,
  ProgressCount,
  RepositoryName,
  RowHint,
  RowHintOptions,
  TASK_AGENTS_MARK_SIZE,
  TASK_ROW_CELL,
  TaskRow,
  type TaskRowCell,
  Time,
  VisuallyHidden,
} from "@repo/ui";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import {
  REPLAY_UNMASKED,
  ReplayMask,
  ReplayUnmask,
  ReplayWords,
} from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useCallback, useRef } from "react";
import { TaskAgentGlyphs, TaskLeadGlyph } from "../entities/task-row-glyphs.js";
import { renameWrite } from "../rename-write.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useNamedTask } from "../task-list-collections.js";
import { PullRequestCard } from "../tasks/pull-request-card.js";
import { PullRequestChip } from "../tasks/pull-request-chip.js";
import { openTaskInTab } from "../tasks/task-menu-items.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { TaskKey } from "../tasks/task-standing.js";
import { useDescriptionDraft } from "../tasks/use-description-draft.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useMarkedUnread, useTaskUnread } from "../tasks/use-task-looks.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { type MenuEntry, rowMenu } from "./action-menu.js";
import {
  type OpenedTask,
  TASK_MENU_KIND,
  type TaskRowTab,
  useTaskMenuItems,
} from "./task-actions.js";
import { SIDEBAR_ROW_TIME, TaskRowStatus } from "./task-card.js";
import {
  AssigneeChip,
  PriorityChip,
  StatusChip,
  taskSubject,
  WaitingCount,
} from "./task-row-parts.js";
import { type ChosenRows, chosenRowMenu } from "./tasks-selection.js";

function flagOf(blocked: boolean, drafted: boolean): ReactNode {
  if (drafted) return <DraftMark aria-hidden="true" />;

  return blocked ? <BlockedMark aria-hidden="true" /> : undefined;
}

function stillOpen(
  pullRequest: TaskPullRequestLine,
): pullRequest is TaskPullRequestLine & { readonly url: string } {
  const open =
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT;

  return open && pullRequest.url !== undefined;
}

export function openPullRequests(pullRequests: readonly TaskPullRequestLine[]) {
  return pullRequests.filter(stillOpen);
}

function OpenPullRequests({ task }: { task: TaskSummary }): React.JSX.Element | null {
  const openLink = useOpenLink();
  const open = openPullRequests(useTaskPullRequests(task.id));

  if (open.length === 0) return null;

  return (
    <>
      {open.map((pullRequest) => (
        <ReplayMask key={pullRequest.url}>
          <PullRequestChip
            key={pullRequest.url}
            pullRequest={pullRequest}
            card={
              <PullRequestCard
                pullRequest={pullRequest}
                place={{ taskId: task.id }}
                lines={pullRequest}
                opener={openerOf(pullRequest)}
              />
            }
            onOpen={() => openLink(pullRequest.url)}
          />
        </ReplayMask>
      ))}
    </>
  );
}

export function OwnTask({
  handed,
  typedNames,
  children,
}: {
  handed: TaskSummary;
  typedNames: TaskNames;
  children: (task: TaskSummary) => ReactNode;
}): React.JSX.Element {
  return <>{children(useNamedTask(handed.id, typedNames) ?? handed)}</>;
}

export function TaskListRow({
  tasks,
  task,
  opened,
  workspaceName,
  cells,
  content,
  repositoryName,
  assigneeHeld = false,
  subTasks,
  chosen,
  onOpen,
  onStanding,
  depth,
  nest,
  fold,
  menuGroups = [],
  unlisted = false,
  more = true,
  unread,
  card,
  place,
  placeKey,
}: {
  tasks: TaskRowTab;
  task: TaskSummary;
  opened: OpenedTask | undefined;
  workspaceName: string;
  cells: readonly TaskRowCell[];
  content?: Partial<Record<TaskRowCell, ReactNode>> | undefined;
  repositoryName?: string | undefined;
  assigneeHeld?: boolean | undefined;
  subTasks?: ChildTaskCount | undefined;
  chosen: ChosenRows | undefined;
  onOpen: () => void;
  onStanding: (standing: TaskStanding) => void;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  fold?: ListRowFold | undefined;
  menuGroups?: readonly (readonly MenuEntry[])[] | undefined;
  unlisted?: boolean | undefined;
  more?: boolean | undefined;
  unread?: boolean | undefined;
  card?: ReactNode;
  place?: VirtualRowPlace | undefined;
  placeKey?: string | undefined;
}): React.JSX.Element {
  const marked = useMarkedUnread(task.id);
  const drafted = useDescriptionDraft(task.id) !== undefined;
  const pictures = useRepositoryPictures();
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(task.id, renameWrite(renaming, TASK_RENAME_TERMS));
  useAnnounceShown(ANNOUNCE.ALERT, rename.refused ? RENAME_FAILED_NOTE : "");
  const drawn = (cell: TaskRowCell) => cells.includes(cell);
  const pullRequests = useTaskPullRequests(task.id);

  const agentsSaidByChips =
    drawn(TASK_ROW_CELL.PULL_REQUESTS) &&
    openPullRequests(pullRequests).length > 0 &&
    taskAgentsStatus(task.agents, pullRequests).kind === TASK_AGENTS_STATUS.PULL_REQUEST;

  const actions = useTaskMenuItems(tasks, task.id, {
    rename: rename.begin,
    drawn: true,
    kind: TASK_MENU_KIND.ROW,
    unread: unread ?? marked,
    chips: {
      status: drawn(TASK_ROW_CELL.STATUS),
      priority: drawn(TASK_ROW_CELL.PRIORITY),
      assignee: drawn(TASK_ROW_CELL.ASSIGNEE) && !assigneeHeld,
    },
    opened,
  });

  const press = useRef<HTMLButtonElement | null>(null);
  const key = task.number === undefined ? undefined : taskKey(workspaceName, task.number);

  const repository =
    task.repository === null
      ? undefined
      : (repositoryName ?? repositoryLabel(task.repository, [{ repository: task.repository }]));

  const own = unlisted
    ? rowMenu("Task", menuGroups, tasks.shown, true)
    : {
        ...rowMenu("Task", [...menuGroups, ...actions.groups()], tasks.shown, true),
        footer: actions.footer,
        subject: taskSubject(task, repository, key),
      };

  const menu = rename.editing
    ? undefined
    : chosen === undefined
      ? own
      : chosenRowMenu(own.thing, chosen, tasks.shown);

  const endedByKey = useRefocusAfterEdit(rename.editing, press);

  const spoken = [
    drawn(TASK_ROW_CELL.KEY) ? key : undefined,
    drawn(TASK_ROW_CELL.STATUS) && !unlisted ? TASK_STATUS_WORDS[statusOf(task)] : undefined,
    task.blocked === true ? BLOCKED_WORDS : undefined,
    drafted ? DRAFT_WORD : undefined,
  ]
    .flatMap((each) => (each === undefined ? [] : [`, ${each}`]))
    .join("");

  const row = (
    <TaskRow
      taskId={task.id}
      name={task.name}
      said={
        spoken === "" ? undefined : (
          <VisuallyHidden {...{ [FIND_SKIP_ATTRIBUTE]: "" }}>
            <ReplayMask>{spoken}</ReplayMask>
          </VisuallyHidden>
        )
      }
      flag={flagOf(task.blocked === true, drafted)}
      cells={cells}
      content={
        unlisted
          ? { ...content }
          : {
              [TASK_ROW_CELL.PRIORITY]: (
                <ReplayUnmask>
                  <PriorityChip task={task} look={CHIP_LOOK.TOOLBAR} onStanding={onStanding} />
                </ReplayUnmask>
              ),
              [TASK_ROW_CELL.KEY]: (
                <ReplayMask>
                  <TaskKey workspaceName={workspaceName} number={task.number} decorative />
                </ReplayMask>
              ),
              [TASK_ROW_CELL.STATUS]: (
                <ReplayUnmask>
                  <StatusChip task={task} look={CHIP_LOOK.TOOLBAR} onStanding={onStanding} />
                </ReplayUnmask>
              ),
              [TASK_ROW_CELL.ASSIGNEE]: assigneeHeld ? null : (
                <AssigneeChip task={task} look={CHIP_LOOK.TOOLBAR} onStanding={onStanding} />
              ),
              [TASK_ROW_CELL.PULL_REQUESTS]: drawn(TASK_ROW_CELL.PULL_REQUESTS) ? (
                <OpenPullRequests task={task} />
              ) : null,
              [TASK_ROW_CELL.SUB_TASKS]:
                subTasks === undefined ? null : (
                  <ReplayUnmask>
                    <ProgressCount
                      done={subTasks.finished}
                      total={subTasks.total}
                      label={`${subTasks.finished} of ${subTasks.total} sub-tasks finished`}
                    />
                  </ReplayUnmask>
                ),
              [TASK_ROW_CELL.REPOSITORY]: drawn(TASK_ROW_CELL.REPOSITORY) ? (
                <ReplayWords masked={task.repository !== null}>
                  <RepositoryName
                    repository={task.repository}
                    label={repository}
                    pictures={pictures}
                  />
                </ReplayWords>
              ) : null,
              [TASK_ROW_CELL.AGENTS]:
                drawn(TASK_ROW_CELL.AGENTS) && !agentsSaidByChips ? (
                  <TaskRowStatus task={task} size={TASK_AGENTS_MARK_SIZE.MEDIUM} />
                ) : null,
              [TASK_ROW_CELL.UPDATED]: drawn(TASK_ROW_CELL.UPDATED) ? (
                <ReplayUnmask>
                  <Time at={taskTime(task, TASK_ORDER.UPDATED)} hint={false} />
                </ReplayUnmask>
              ) : null,
              ...content,
            }
      }
      editor={
        rename.editing ? (
          <InlineEdit
            value={rename.asked ?? task.name}
            label="Task name"
            maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
            editing
            onEnd={(edit) => {
              endedByKey(edit.byKey);
              void rename.end(edit.value);
            }}
          />
        ) : undefined
      }
      note={rename.refused ? RENAME_FAILED_NOTE : undefined}
      menu={menu}
      more={more}
      unread={unread === true}
      hint={card === undefined || rename.editing ? undefined : { Hint: RowHint, label: task.name }}
      disabled={actions.deletion.busy}
      onOpen={onOpen}
      onOpenInTab={openTaskInTab(tasks.workspaces, task)}
      pressRef={press}
      depth={depth}
      nest={nest}
      fold={fold}
      settled={!unlisted && taskFinished(task)}
      place={place}
      placeKey={placeKey}
    >
      {actions.dialog}
    </TaskRow>
  );

  return card === undefined ? row : <RowHintOptions card={card}>{row}</RowHintOptions>;
}

export function SidebarTaskListRow({
  tasks,
  taskId,
  handed,
  opened,
  lead,
  waits,
  at,
  card,
  current,
  more,
  place,
  nest,
  depth,
  fold,
  onOpen,
}: {
  tasks: TaskRowTab;
  taskId: string;
  handed: TaskSummary | undefined;
  opened: OpenedTask | undefined;
  lead: AgentSummary;
  waits: number;
  at: number;
  card: ReactNode;
  current: boolean;
  more: boolean;
  place: VirtualRowPlace | undefined;
  nest: ListRowNest | undefined;
  depth: number;
  fold: ListRowFold;
  onOpen: () => void;
}): React.JSX.Element {
  const staged = useAppStateSlice(selectFixtureStaged) === true;
  const unread = useTaskUnread(handed, staged) === true;
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(taskId, renameWrite(renaming, TASK_RENAME_TERMS));
  useAnnounceShown(ANNOUNCE.ALERT, rename.refused ? RENAME_FAILED_NOTE : "");
  const press = useRef<HTMLButtonElement | null>(null);
  const endedByKey = useRefocusAfterEdit(rename.editing, press);
  const name = handed?.name ?? "";

  const actions = useTaskMenuItems(tasks, taskId, {
    rename: rename.begin,
    drawn: true,
    kind: TASK_MENU_KIND.ROW,
    unread,
    opened,
  });

  const holdPress = useCallback((held: HTMLElement | null) => {
    press.current = held instanceof HTMLButtonElement ? held : null;
  }, []);

  const menu = rename.editing
    ? undefined
    : {
        ...rowMenu("Task", actions.groups(), tasks.shown, true),
        footer: actions.footer,
        subject: actions.subject,
      };

  return (
    <>
      <RowHintOptions card={card}>
        <ListRow
          ref={holdPress}
          density={LIST_DENSITY.DENSE}
          ink={LIST_ROW_INK.SIDEBAR}
          leading={<TaskLeadGlyph status={handed?.status} />}
          title={
            rename.editing ? (
              <InlineEdit
                value={rename.asked ?? name}
                label="Task name"
                maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
                editing
                onEnd={(edit) => {
                  endedByKey(edit.byKey);
                  rename.end(edit.value);
                }}
              />
            ) : (
              <OneLine words={name}>
                <ReplayMask>{name}</ReplayMask>
              </OneLine>
            )
          }
          description={rename.refused ? <span>{RENAME_FAILED_NOTE}</span> : undefined}
          metaPresses
          meta={
            rename.editing ? null : (
              <span className={SIDEBAR_ROW_TIME} {...REPLAY_UNMASKED}>
                <WaitingCount count={waits} />
                <ReplayMask>
                  <TaskAgentGlyphs agent={lead} />
                </ReplayMask>
                <Time at={at} hint={false} />
              </span>
            )
          }
          current={current ? LIST_ROW_CURRENT.PAGE : undefined}
          unread={unread}
          hint={rename.editing ? undefined : { Hint: RowHint, label: name }}
          disabled={actions.deletion.busy}
          onPress={rename.editing ? undefined : onOpen}
          menu={menu}
          more={more}
          place={place}
          depth={depth}
          nest={nest}
          lineage
          fold={fold}
        />
      </RowHintOptions>
      {actions.dialog}
    </>
  );
}
