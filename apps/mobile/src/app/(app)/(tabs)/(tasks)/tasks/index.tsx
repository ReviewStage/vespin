import { useEffect } from "react";
import { sinceLaunch } from "../../../../../launch-phases.js";
import { TasksListScreen } from "../../../../../screens/task-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

function useScreenLog() {
  useEffect(() => {
    console.log(`[tab-diag] %s screenMounted ${Math.round(sinceLaunch() ?? -1)}`, "tasks");

    return () =>
      console.log(`[tab-diag] %s screenUnmounted ${Math.round(sinceLaunch() ?? -1)}`, "tasks");
  }, []);
}

export default function TasksScreen() {
  useScreenLog();

  return <TasksListScreen />;
}
