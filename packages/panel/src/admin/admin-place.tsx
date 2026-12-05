import { ADMIN_METRICS_WINDOW_DEFAULT, type AdminMetricsWindow } from "@repo/features/admin-wire";
import { useState } from "react";
import { AdminViews } from "./admin-views.js";
import { AppAdminDoors } from "./app-admin-doors.js";
import type { AdminTab, AdminView } from "./routing.js";

const unframed = (_tab: AdminTab, content: React.JSX.Element) => content;

const noSignOut = async () => undefined;

export interface AdminPlaceProps {
  readonly view: AdminView;
  readonly onOpen: (view: AdminView) => void;
}

export function AdminPlace(props: AdminPlaceProps): React.JSX.Element {
  return (
    <div className="admin-place flex min-h-0 flex-1 flex-col">
      <AppAdminDoors>
        <AppAdminViews {...props} />
      </AppAdminDoors>
    </div>
  );
}

function AppAdminViews({ view, onOpen }: AdminPlaceProps): React.JSX.Element {
  const [windowDays, setWindowDays] = useState<AdminMetricsWindow>(ADMIN_METRICS_WINDOW_DEFAULT);

  return (
    <AdminViews
      view={view}
      onOpen={onOpen}
      windowDays={windowDays}
      onWindowDaysChange={setWindowDays}
      account={undefined}
      onSignOut={noSignOut}
      frame={unframed}
    />
  );
}
