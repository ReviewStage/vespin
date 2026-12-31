import { createLazyRoute } from "@tanstack/react-router";
import { useShellPlaces } from "./desktop-shell.js";
import { TasksPage } from "./tasks-page.js";

function BoardRoutePlace(): React.JSX.Element {
  const { tasks, room, phoneBack, tasksPagesHeld, sidebar } = useShellPlaces();
  const workspaceId = tasks.workspace?.id;
  const held = workspaceId === undefined ? undefined : tasksPagesHeld.of(workspaceId);

  return (
    <TasksPage
      tasks={tasks}
      room={room}
      phoneStart={phoneBack}
      held={held}
      staged={sidebar.staged}
    />
  );
}

export const boardLazyRoute = createLazyRoute("/places/$workspace/tasks")({
  component: BoardRoutePlace,
});
