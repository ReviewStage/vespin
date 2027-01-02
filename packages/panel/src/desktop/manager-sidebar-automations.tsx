import { EmptyState } from "@repo/ui";
import { MANAGER_SIDEBAR_TAB } from "./manager-page-held.js";
import { MANAGER_SIDEBAR_LOOK } from "./manager-sidebar.js";

const LOOK = MANAGER_SIDEBAR_LOOK[MANAGER_SIDEBAR_TAB.AUTOMATIONS];

export function ManagerSidebarAutomations(): React.JSX.Element {
  return <EmptyState icon={LOOK.icon} title={LOOK.label} />;
}
