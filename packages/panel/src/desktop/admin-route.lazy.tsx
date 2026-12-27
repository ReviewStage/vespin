import { createLazyRoute } from "@tanstack/react-router";
import { useAdminView } from "../admin/admin-route.js";
import { useAdminDoor } from "../places/routed-doors.js";
import { DesktopAdmin } from "./desktop-admin.js";
import { AdminRouteLoading, useShellPlaces } from "./desktop-shell.js";

function AdminRoutePlace(): React.JSX.Element {
  const { tasks, phoneBack, adminAccess } = useShellPlaces();
  const view = useAdminView();
  const admin = useAdminDoor(tasks);

  if (!adminAccess) return <AdminRouteLoading />;

  return (
    <DesktopAdmin
      phoneBack={phoneBack}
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
