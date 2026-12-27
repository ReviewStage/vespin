import type { Task } from "@repo/features/task-wire";
import type { ReactNode } from "react";
import type { DescriptionRoom } from "../tasks/description-body.js";
import type { TaskRelationDoor } from "../tasks/task-relation-menu.js";
import { OverviewRelations } from "./overview-relations.js";
import { useQuickAdd } from "./quick-add.js";
import type { RelatedTasksControl } from "./related-tasks.js";

export function OverviewHead({
  task,
  tasks,
  door,
  room,
  agents,
  onOpenTask,
}: {
  task: Task;
  tasks: RelatedTasksControl;
  door: TaskRelationDoor;
  room: DescriptionRoom;
  agents: ReactNode;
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
    </>
  );
}
