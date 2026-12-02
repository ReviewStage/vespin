import type { Task } from "@repo/features/task-wire";
import type { ReactNode } from "react";
import type { DescriptionRoom } from "../tasks/description-body.js";
import type { TaskRelationDoor } from "../tasks/task-relation-menu.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { OverviewRelations } from "./overview-relations.js";
import { useQuickAdd } from "./quick-add.js";

export function OverviewHead({
  task,
  tasks,
  door,
  room,
  agents,
  pages,
  onOpenTask,
}: {
  task: Task;
  tasks: TasksControl;
  door: TaskRelationDoor;
  room: DescriptionRoom;
  agents: ReactNode;
  pages: ReactNode;
  onOpenTask: (taskId: string) => void;
}): React.JSX.Element {
  const quick = useQuickAdd(tasks, {
    parentTaskId: task.id,
    ...(task.repository === null ? undefined : { repository: task.repository }),
  });

  return (
    <>
      <OverviewRelations
        task={task}
        tasks={tasks}
        door={door}
        quick={quick}
        room={room}
        onOpenTask={onOpenTask}
      />
      {agents}
      {pages}
    </>
  );
}
