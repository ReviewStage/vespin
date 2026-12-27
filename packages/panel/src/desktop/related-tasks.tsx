import { pullRequestsOfTask } from "@repo/features/task-agents-model";
import { childTaskCounts } from "@repo/features/task-list-model";
import type { TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import { LIST_COLUMN, type ListColumn, TASK_PROPERTY } from "@repo/features/tasks-page-model";
import { taskKey } from "@repo/features/workspace-key";
import type { ListRowFold } from "@repo/ui";
import { type ReactNode, useMemo, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useFindOpen } from "../find-in-tab.js";
import { TASKS_BELOW, useTasksBelow } from "../task-list-collections.js";
import type { DescriptionRoom } from "../tasks/description-body.js";
import { useListedTaskPullRequests } from "../tasks/use-task-work.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import type { MenuEntry } from "./action-menu.js";
import { useFittedColumns } from "./fitted-columns.js";
import { nestsOf } from "./nested-rows.js";
import { QUICK_ADD_ORDER, type QuickAdd, QuickAddLines, rowQuickAddLine } from "./quick-add.js";
import { openedTaskOf, type RowTabTasks, taskRowTab } from "./task-actions.js";
import { OwnTask, openPullRequests, TaskListRow } from "./task-list-row.js";
import {
  RELATED_TASK_CELLS,
  TASK_ROW_CELL,
  type TaskRowCell,
  taskRowFit,
  VirtualTaskRows,
} from "./task-row.js";
import { useStandingDoor } from "./task-row-parts.js";
import { useTasksSelection } from "./tasks-selection.js";

export interface RelatedTaskRow {
  readonly task: TaskSummary;
  readonly relation?: ReactNode;
  readonly relationWords?: string;
  readonly depth?: number;
  readonly fold?: ListRowFold;
  readonly menu?: readonly (readonly MenuEntry[])[];
  readonly unlisted?: boolean;
}

const OWN_CELL_ROOM: Partial<Record<TaskRowCell, number>> = {
  [TASK_ROW_CELL.RELATION]: 120,
  [TASK_ROW_CELL.PULL_REQUESTS]: 72,
  [TASK_ROW_CELL.SUB_TASKS]: 76,
};

const LIST_COLUMNS: ReadonlySet<string> = new Set(
  [...Object.values(TASK_PROPERTY), ...Object.values(LIST_COLUMN)].filter(
    (column) => column !== LIST_COLUMN.SUB_TASKS,
  ),
);

function isListColumn(cell: TaskRowCell): cell is TaskRowCell & ListColumn {
  return LIST_COLUMNS.has(cell);
}

function ownRoom(cells: readonly TaskRowCell[]): number {
  return cells.reduce((room, cell) => room + (OWN_CELL_ROOM[cell] ?? 0), 0);
}

function drawnCells(
  rows: readonly RelatedTaskRow[],
  subTasks: ReadonlyMap<string, unknown>,
  pullRequests: readonly TaskPullRequests[] | undefined,
): readonly TaskRowCell[] {
  const filled: Partial<Record<TaskRowCell, boolean>> = {
    [TASK_ROW_CELL.RELATION]: rows.some(({ relation }) => relation !== undefined),
    [TASK_ROW_CELL.PULL_REQUESTS]: rows.some(
      ({ task }) => openPullRequests(pullRequestsOfTask(pullRequests, task.id)).length > 0,
    ),
    [TASK_ROW_CELL.SUB_TASKS]: rows.some(({ task }) => subTasks.has(task.id)),
  };

  return RELATED_TASK_CELLS.filter((cell) => filled[cell] ?? true);
}

export type RelatedTasksControl = RowTabTasks &
  Pick<TasksControl, "workspace" | "typedNames" | "region" | "agents">;

export function RelatedTasks({
  tasks,
  label,
  rows,
  adding,
  room,
  onOpenTask,
}: {
  tasks: RelatedTasksControl;
  label: string;
  rows: readonly RelatedTaskRow[];
  adding?: { readonly quick: QuickAdd; readonly label: string } | undefined;
  room: DescriptionRoom;
  onOpenTask: (taskId: string) => void;
}): React.JSX.Element {
  const standing = useStandingDoor(tasks);
  const setStanding = standing.set;
  const selection = useTasksSelection(tasks, new Set(rows.map((row) => row.task.id)));
  const workspaceName = tasks.workspace?.name ?? "";
  const rowTab = taskRowTab(tasks);
  const opened = openedTaskOf(tasks);

  const keys = useMemo(() => rows.map(({ task }) => task.id), [rows]);
  const children = useTasksBelow(keys, TASKS_BELOW.CHILDREN, rows[0]?.task.workspaceId);

  const subTasks = useMemo(() => {
    const shown = new Map(rows.map(({ task }) => [task.id, task]));

    for (const child of children) shown.set(child.id, child);

    return childTaskCounts([...shown.values()]);
  }, [rows, children]);

  const [list, setList] = useState<HTMLDivElement | null>(null);
  const pullRequests = useListedTaskPullRequests();
  const filled = drawnCells(rows, subTasks, pullRequests);

  const fitted = useFittedColumns(list, filled.filter(isListColumn), {
    reserved: ownRoom(filled),
  });

  const cells = filled.filter((cell) => !isListColumn(cell) || fitted.includes(cell));
  const more = !useCoarsePointer();
  const nests = nestsOf(rows.map(({ depth = 0 }) => ({ depth })));

  const fit = useMemo(
    () =>
      taskRowFit(
        rows.map(({ task, relationWords }) => ({
          key: task.number === undefined ? undefined : taskKey(workspaceName, task.number),
          relation: relationWords,
        })),
      ),
    [rows, workspaceName],
  );

  const finding = useFindOpen();

  return (
    <div ref={setList} className="related-tasks min-w-0">
      <VirtualTaskRows
        id={selection.regionId}
        label={label}
        cells={cells}
        more={more}
        selection={{ selected: selection.selected, onChange: selection.onChange }}
        scroller={room.scroller}
        shiftedBy={room.column}
        keys={keys}
        overscan={finding ? keys.length : undefined}
        fit={fit}
        after={
          adding === undefined || !adding.quick.shown
            ? undefined
            : {
                label: adding.label,
                lines: (
                  <QuickAddLines
                    quick={adding.quick}
                    line={rowQuickAddLine(cells)}
                    order={QUICK_ADD_ORDER.ADDS_FIRST}
                  />
                ),
              }
        }
      >
        {(index, place) => {
          const row = rows[index];

          if (row === undefined) return null;
          const { task: handed, relation, depth, fold, menu, unlisted } = row;

          return (
            <OwnTask key={handed.id} handed={handed} typedNames={tasks.typedNames}>
              {(task) => (
                <TaskListRow
                  place={place}
                  tasks={rowTab}
                  task={task}
                  opened={opened}
                  workspaceName={workspaceName}
                  cells={cells}
                  subTasks={subTasks.get(task.id)}
                  content={{ [TASK_ROW_CELL.RELATION]: relation }}
                  chosen={selection.chosenOf(task.id)}
                  onOpen={() => onOpenTask(task.id)}
                  onStanding={(standing) => setStanding(task, standing)}
                  depth={depth}
                  nest={nests[index]}
                  fold={fold}
                  menuGroups={menu}
                  unlisted={unlisted}
                  more={more}
                />
              )}
            </OwnTask>
          );
        }}
      </VirtualTaskRows>
      {selection.dialog}
      {standing.dialog}
    </div>
  );
}
