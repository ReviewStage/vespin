import { createLazyRoute } from "@tanstack/react-router";
import {
  useShellPlaces,
  VersionHistoryFrame,
  VersionHistoryRouteLoading,
} from "./desktop-shell.js";
import { TaskVersionHistory } from "./desktop-version-history.js";

function VersionHistoryPlace(): React.JSX.Element {
  const { tasks, sidebar, room, history, settings } = useShellPlaces(
    ({ tasks, sidebar, room, history, settings }) => ({ tasks, sidebar, room, history, settings }),
  );

  if (!tasks.history.open) return <VersionHistoryRouteLoading />;

  return (
    <VersionHistoryFrame>
      {(exit) => (
        <TaskVersionHistory
          sidebar={sidebar}
          room={room}
          history={history}
          tasks={tasks}
          account={settings.account}
          onExit={exit}
          onRestored={history.onLeaveVersionHistory}
        />
      )}
    </VersionHistoryFrame>
  );
}

export const versionHistoryLazyRoute = createLazyRoute("/version-history")({
  component: VersionHistoryPlace,
});
