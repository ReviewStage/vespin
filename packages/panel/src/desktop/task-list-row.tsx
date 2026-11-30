import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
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
  InlineEdit,
  type ListRowFold,
  type ListRowNest,
  ProgressCount,
  RepositoryName,
  RowHint,
  RowHintOptions,
  TASK_AGENTS_MARK_SIZE,
  TASK_ROW_CELL,
  TaskRow,
  type TaskRowCell,
  type TaskRowEdges,
  Time,
  VisuallyHidden,
} from "@repo/ui";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import { ReplayMask, ReplayUnmask, ReplayWords } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef } from "react";
import { renameWrite } from "../rename-write.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useNamedTask } from "../task-list-collections.js";
import { PullRequestCard } from "../tasks/pull-request-card.js";
import { PullRequestChip } from "../tasks/pull-request-chip.js";
import { openTaskInTab } from "../tasks/task-menu-items.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import { TaskKey } from "../tasks/task-standing.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { useMarkedUnread } from "../tasks/use-task-looks.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { type MenuEntry, rowMenu } from "./action-menu.js";
import {
  type OpenedTask,
  TASK_MENU_KIND,
  type TaskRowTab,
  useTaskMenuItems,
} from "./task-actions.js";
import { TaskRowStatus } from "./task-card.js";
import { AssigneeChip, PriorityChip, StatusChip, taskSubject } from "./task-row-parts.js";
import { type ChosenRows, chosenRowMenu } from "./tasks-selection.js";

/**
 * task-list-row.tsx -- one task's row as every list of tasks draws it: the Tasks page's List and a task's related tasks alike, so the two never drift.
 *
 * It is `@repo/ui`'s `TaskRow` (`task-row.tsx`) filled with the task: its
 * press opens it; the chips that change its priority, its status, and its
 * assignee stand where it stands, each changing it there
 * (`task-row-parts.tsx`); its key; and each of its open pull requests as the
 * compact chip the plan's Agents list draws (`pull-request-chip.tsx`),
 * hanging the pull request's card and opening it as a link to it does
 * (`use-open-link.ts`); its repository, led by its owner's picture; how its
 * agents stand (`TaskAgentsMark`); and when it last moved. The rest of a
 * list's cells are the list's own (`content`): the Tasks page's what waits
 * on the reader and its creator; a related task's kind leading it. Each
 * cell stands only where the row's list draws it (`cells`). Its trailing
 * run is led by the stop sign of a task blocked by another
 * (`BlockedMark`), which the press says after the status, and holds how
 * many of its sub-tasks are finished, "1/3", as the sidebar's row says it;
 * where its open pull requests stand as chips, how its agents stand is
 * left out while it would only say one is open. A task done or canceled
 * stands muted, its name in the quieter ink.
 *
 * Its menu is the task's own, after any groups its list leads it with (a
 * related task's Change relation), whose Rename makes its name its field until
 * the edit ends; chosen among several, its ⋯, right-click, and menu key
 * offer the selection bar's acts on every task chosen, as a Mac's list
 * does, and one not chosen keeps its own menu. Its list may leave its ⋯
 * out (`more`), as both lists do for a finger, its menu then a long press,
 * a right-click, or the menu key away. A list that counts its rows unread
 * as the sidebar does, Home's Recent, hands the row whether it is (`unread`),
 * its name then in the heavier weight and its menu's Mark as read agreeing,
 * and may hang the task's card beside it while the pointer rests on it
 * (`card`).
 */

/** A pull request still open on GitHub, a draft or one in its merge queue among them, whose page the service sent, which its chip links to. */
function stillOpen(
  pullRequest: TaskPullRequestLine,
): pullRequest is TaskPullRequestLine & { readonly url: string } {
  const open =
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT;

  return open && pullRequest.url !== undefined;
}

/** Those of a task's pull requests (`pullRequestsOfTask`) still open on GitHub, which its row draws a chip for each of. */
export function openPullRequests(pullRequests: readonly TaskPullRequestLine[]) {
  return pullRequests.filter(stillOpen);
}

/** Each of a task's open pull requests as its chip, hanging its card; nothing where it has none. */
function OpenPullRequests({ task }: { task: TaskSummary }): React.JSX.Element | null {
  // Its page opens as a link to it does: in its Pull request tab where the window opens one, else on GitHub.
  const openLink = useOpenLink();
  const open = openPullRequests(useTaskPullRequests(task.id));

  if (open.length === 0) return null;

  return (
    <>
      {/* Note that a pull request's number names the person's work, so it is masked in a screen recording. */}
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

/**
 * Draws a row of the task `handed` as the list holds it now, so a delivery
 * moving that task alone, as each turn of its agents does, draws this row and
 * not the list holding it (`useRecentTasks`, `useNamedTasksAtRest`); the task
 * handed stands until the list holds it, as a row leaving or one not listed
 * yet does.
 */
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

/** One task's row, its cells those its list draws. */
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
  edges,
  unread,
  card,
  place,
  placeKey,
}: {
  tasks: TaskRowTab;
  task: TaskSummary;
  /** The task the window has open (`openedTaskOf`), which its menu reads where it is this one. */
  opened: OpenedTask | undefined;
  workspaceName: string;
  /** The cells its list draws, the same for every row of it. */
  cells: readonly TaskRowCell[];
  /** What its list stands in the cells only that list draws, beside the chips, key, and pull requests every row draws. */
  content?: Partial<Record<TaskRowCell, ReactNode>> | undefined;
  /** The task's repository as its menu's head says it: its name alone, unless another repository the list draws shares it. */
  repositoryName?: string | undefined;
  /** Whether its group's head says who it is assigned to, so its own assignee's cell stands empty. */
  assigneeHeld?: boolean | undefined;
  /** How many of its sub-tasks are finished, of all of them, in the cell that says it; none where it has none. */
  subTasks?: ChildTaskCount | undefined;
  /** The selection it stands in, where it is one of several chosen: how many, and what the bar does to them all. */
  chosen: ChosenRows | undefined;
  onOpen: () => void;
  onStanding: (standing: TaskStanding) => void;
  /** How deep it stands nested under other rows: 0, at the top, unless said. */
  depth?: number | undefined;
  /** Where it stands among its siblings, in a list that nests rows, which a reader hears with its level; none in a list that nests none. */
  nest?: ListRowNest | undefined;
  /** The rows nested under it, which it folds; none where it holds none. */
  fold?: ListRowFold | undefined;
  /** Its list's own groups, ahead of the task's menu: a related task's relation to change. */
  menuGroups?: readonly (readonly MenuEntry[])[] | undefined;
  /** Whether the window does not list the task yet, so only its name, its list's own cells, and its list's own menu groups stand, none of what its standing would say or change. */
  unlisted?: boolean | undefined;
  /** Whether it draws its menu's ⋯, as its list says (`TaskRows`'s `more`). */
  more?: boolean | undefined;
  /** What room it keeps at its edges, as its list says (`TaskRows`'s `edges`). */
  edges?: TaskRowEdges | undefined;
  /** Whether its list counts it unread as the sidebar's row does, its name in the heavier weight; where its list counts none, its menu reads whether it is marked so and its name stands in the label's weight. */
  unread?: boolean | undefined;
  /** The task's card, hung beside the row while the pointer rests on its press; none where its list hangs none. */
  card?: ReactNode;
  /** Where it stands in a run drawing only the rows near the view (`VirtualRows`); none where its list draws every row. */
  place?: VirtualRowPlace | undefined;
  /** Its key on a page keeping the reader's place as rows land above them (`useNewAbove`), where its list draws every row; none otherwise. */
  placeKey?: string | undefined;
}): React.JSX.Element {
  const marked = useMarkedUnread(task.id);
  const pictures = useRepositoryPictures();
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(task.id, renameWrite(renaming, TASK_RENAME_TERMS));
  useAnnounceShown(ANNOUNCE.ALERT, rename.refused ? RENAME_FAILED_NOTE : "");
  const drawn = (cell: TaskRowCell) => cells.includes(cell);
  const pullRequests = useTaskPullRequests(task.id);

  // Note that where its open pull requests stand as chips, the agents' mark is left out while it would only say one is open, so the run says it once.
  const agentsSaidByChips =
    drawn(TASK_ROW_CELL.PULL_REQUESTS) &&
    openPullRequests(pullRequests).length > 0 &&
    taskAgentsStatus(task.agents, pullRequests).kind === TASK_AGENTS_STATUS.PULL_REQUEST;

  const actions = useTaskMenuItems(tasks, task.id, task.name, {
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

  // Note that a task not listed yet offers only its list's groups, because the task's own acts read the listed task, which is not there to read.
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

  // Note that the marks before the name are a control and decoration to a screen reader, so the key and status are said in the press, and left out of find, which finds them drawn.
  const spoken = [
    drawn(TASK_ROW_CELL.KEY) ? key : undefined,
    drawn(TASK_ROW_CELL.STATUS) && !unlisted ? TASK_STATUS_WORDS[statusOf(task)] : undefined,
    task.blocked === true ? BLOCKED_WORDS : undefined,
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
      flag={task.blocked === true ? <BlockedMark aria-hidden="true" /> : undefined}
      cells={cells}
      content={
        unlisted
          ? { ...content }
          : {
              // Note that a task from a service before priorities offers No priority, as one before statuses stands under Todo.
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
                  <ProgressCount
                    done={subTasks.finished}
                    total={subTasks.total}
                    label={`${subTasks.finished} of ${subTasks.total} sub-tasks finished`}
                  />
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
                <Time at={taskTime(task, TASK_ORDER.UPDATED)} hint={false} />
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
      edges={edges}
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

  // Note that the card reaches the row's hint by its options, because the row takes its hint as a component, which must stay one across renders.
  return card === undefined ? row : <RowHintOptions card={card}>{row}</RowHintOptions>;
}
