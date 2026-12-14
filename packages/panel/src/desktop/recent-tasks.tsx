import { repositoryLabel } from "@repo/features/task-list-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { type ListColumn, TASK_PROPERTY } from "@repo/features/tasks-page-model";
import { workspaceKeyName } from "@repo/features/workspace-wire";
import {
  type GroupFold,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  TASK_ROW_CELL,
  TASK_ROW_EDGES,
  type TaskRowCell,
  TaskRowSkeleton,
  TaskRows,
  useMinute,
} from "@repo/ui";
import { assigneeFace } from "@repo/ui/actor-model";
import { memo, type ReactNode, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useMemberDirectory } from "../member-directory.js";
import { useSteadyDoor } from "../steady-door.js";
import { useNamedTask } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useFittedColumns } from "./fitted-columns.js";
import { SectionSkeleton } from "./person-frame.js";
import { openedTaskOf, taskRowTab } from "./task-actions.js";
import { taskCardOf } from "./task-card.js";
import { TaskListRow } from "./task-list-row.js";
import { type StandingDoor, useStandingDoor } from "./task-row-parts.js";

const CELLS_WITH_FACE = [
  TASK_PROPERTY.STATUS,
  TASK_PROPERTY.REPOSITORY,
  TASK_PROPERTY.ASSIGNEE,
  TASK_PROPERTY.AGENTS,
  TASK_PROPERTY.UPDATED,
] as const satisfies readonly (TaskRowCell & ListColumn)[];

const CELLS_WITHOUT_FACE = CELLS_WITH_FACE.filter((cell) => cell !== TASK_PROPERTY.ASSIGNEE);

const SKELETON_NAMES = ["46%", "38%", "54%"] as const;

const SKELETON_REPOSITORY = "72px";

const SKELETON_MARK = "16px";

const SKELETON_TIME = "24px";

function cellsOf(face: boolean): readonly (TaskRowCell & ListColumn)[] {
  return face ? CELLS_WITH_FACE : CELLS_WITHOUT_FACE;
}

function GlanceRows({
  label,
  cells,
  joinsWalk,
  children,
}: {
  label: string;
  cells: readonly (TaskRowCell & ListColumn)[];
  joinsWalk: boolean;
  children: (cells: readonly TaskRowCell[], more: boolean) => ReactNode;
}): React.JSX.Element {
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const fitted = useFittedColumns(list, cells);
  const more = !useCoarsePointer();

  return (
    <div ref={setList} className="recent-tasks min-w-0">
      <TaskRows
        label={label}
        cells={fitted}
        more={more}
        edges={TASK_ROW_EDGES.UNCHOSEN}
        joinsWalk={joinsWalk}
      >
        {children(fitted, more)}
      </TaskRows>
    </div>
  );
}

const GlanceTaskRow = memo(function GlanceTaskRow({
  handed,
  tasks,
  cells,
  more,
  face,
  repositoryName,
  unread,
  onOpen,
  onStanding,
}: {
  handed: TaskSummary;
  tasks: TasksControl;
  cells: readonly TaskRowCell[];
  more: boolean;
  face: boolean;
  repositoryName: string | undefined;
  unread: (task: TaskSummary) => boolean;
  onOpen: (taskId: string) => void;
  onStanding: StandingDoor["set"];
}): React.JSX.Element {
  const task = useNamedTask(handed.id, tasks.typedNames) ?? handed;
  const now = useMinute();
  const directory = useMemberDirectory();

  return (
    <TaskListRow
      tasks={taskRowTab(tasks)}
      task={task}
      placeKey={task.id}
      opened={openedTaskOf(tasks)}
      workspaceName={tasks.workspace === undefined ? "" : workspaceKeyName(tasks.workspace)}
      cells={cells}
      repositoryName={repositoryName}
      assigneeHeld={face && assigneeFace(task, directory) === undefined}
      chosen={undefined}
      more={more}
      edges={TASK_ROW_EDGES.UNCHOSEN}
      unread={unread(task)}
      card={taskCardOf(tasks, task, now)}
      onOpen={() => onOpen(task.id)}
      onStanding={(asked) => onStanding(task, asked)}
    />
  );
});

export function RecentTasks({
  tasks,
  label,
  listed,
  unread,
  onOpen,
  face = true,
  joinsWalk = false,
}: {
  tasks: TasksControl;
  label: string;
  listed: readonly TaskSummary[];
  unread: (task: TaskSummary) => boolean;
  onOpen: (taskId: string) => void;
  face?: boolean | undefined;
  joinsWalk?: boolean | undefined;
}): React.JSX.Element {
  const standing = useStandingDoor(tasks);
  const open = useSteadyDoor(onOpen);
  const setStanding = useSteadyDoor(standing.set);

  return (
    <>
      <GlanceRows label={label} cells={cellsOf(face)} joinsWalk={joinsWalk}>
        {(cells, more) =>
          listed.map((handed) => (
            <GlanceTaskRow
              key={handed.id}
              handed={handed}
              tasks={tasks}
              cells={cells}
              more={more}
              face={face}
              repositoryName={
                handed.repository === null ? undefined : repositoryLabel(handed.repository, listed)
              }
              unread={unread}
              onOpen={open}
              onStanding={setStanding}
            />
          ))
        }
      </GlanceRows>
      {standing.dialog}
    </>
  );
}

export function RecentTasksSkeleton({
  label,
  face = true,
  fold,
}: {
  label: string;
  face?: boolean | undefined;
  fold?: GroupFold | undefined;
}): React.JSX.Element {
  const blocks: Partial<Record<TaskRowCell, ReactNode>> = {
    [TASK_ROW_CELL.STATUS]: <Skeleton kind={SKELETON_KIND.CIRCLE} width={SKELETON_MARK} />,
    [TASK_ROW_CELL.REPOSITORY]: <Skeleton width={SKELETON_REPOSITORY} />,
    [TASK_ROW_CELL.UPDATED]: <Skeleton width={SKELETON_TIME} />,
  };

  return (
    <SectionSkeleton fold={fold}>
      <SkeletonRegion label={label}>
        <GlanceRows label={label} cells={cellsOf(face)} joinsWalk={false}>
          {(cells) =>
            SKELETON_NAMES.map((name) => (
              <TaskRowSkeleton
                key={name}
                cells={cells}
                name={name}
                content={blocks}
                edges={TASK_ROW_EDGES.UNCHOSEN}
              />
            ))
          }
        </GlanceRows>
      </SkeletonRegion>
    </SectionSkeleton>
  );
}
