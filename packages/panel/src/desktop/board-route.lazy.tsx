import { createLazyRoute } from "@tanstack/react-router";
import { useShellPlaces } from "./desktop-shell.js";
import { mobileBarShown, useBarStanding } from "./mobile-bar.js";
import { TasksPage } from "./tasks-page.js";

function BoardRoutePlace(): React.JSX.Element | null {
  const { tasks, room, tasksPagesHeld, sidebar } = useShellPlaces(
    ({ tasks, room, tasksPagesHeld, sidebar }) => ({ tasks, room, tasksPagesHeld, sidebar }),
  );

  const bar = useBarStanding(tasks);

  if (mobileBarShown(room, tasks, bar)) return null;
  const workspaceId = tasks.workspace?.id;
  const held = workspaceId === undefined ? undefined : tasksPagesHeld.of(workspaceId);

  return <TasksPage tasks={tasks} room={room} held={held} staged={sidebar.staged} />;
}

export const boardLazyRoute = createLazyRoute("/places/$workspace/tasks")({
  component: BoardRoutePlace,
});
