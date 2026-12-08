import { createLazyRoute } from "@tanstack/react-router";
import { useAdminView } from "../admin/admin-route.js";
import { useAdminDoor } from "../places/routed-doors.js";
import { DesktopAdmin } from "./desktop-admin.js";
import { AdminRouteLoading, useShellPlaces } from "./desktop-shell.js";

function AdminRoutePlace(): React.JSX.Element {
  const { tasks, room, adminAccess } = useShellPlaces(({ tasks, room, adminAccess }) => ({
    tasks,
    room,
    adminAccess,
  }));

  const view = useAdminView();
  const admin = useAdminDoor(tasks);

  if (!adminAccess) return <AdminRouteLoading />;

  return (
    <DesktopAdmin
      room={room}
      view={view}
      shown={tasks.shown}
      onOpen={admin.open}
      onBack={admin.back}
    />
  );
}

export const adminLazyRoute = createLazyRoute("/places/$workspace/admin")({
  component: AdminRoutePlace,
});
