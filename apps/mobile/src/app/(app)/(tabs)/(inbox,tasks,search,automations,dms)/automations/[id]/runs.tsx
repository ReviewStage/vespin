// runs.tsx -- every run of the automation the route's `id` names, in the `workspace` a link names it under, newest first, pushed over its page.

import { useLocalSearchParams } from "expo-router";
import { AutomationRunsScreen } from "../../../../../../screens/automation-page-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../../screen-boundary.js";

export default function AutomationRunsRoute() {
  const {
    id = "",
    workspaceId,
    workspace,
  } = useLocalSearchParams<{ id: string; workspaceId?: string; workspace?: string }>();

  return <AutomationRunsScreen automationId={id} workspaceId={workspaceId} workspace={workspace} />;
}
