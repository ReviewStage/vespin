import { EmptyState } from "@repo/ui";
import { MANAGER_SIDEBAR_TAB } from "./manager-page-held.js";
import { MANAGER_SIDEBAR_LOOK } from "./manager-sidebar.js";

const LOOK = MANAGER_SIDEBAR_LOOK[MANAGER_SIDEBAR_TAB.SETTINGS];

export function ManagerSidebarSettings({ onOpen }: { onOpen: () => void }): React.JSX.Element {
  return (
    <EmptyState
      icon={LOOK.icon}
      title={LOOK.label}
      action={{ label: "Open settings", onClick: onOpen }}
    />
  );
}
