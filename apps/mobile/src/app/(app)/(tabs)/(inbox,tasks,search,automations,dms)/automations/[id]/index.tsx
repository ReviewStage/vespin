// index.tsx -- an automation's page, by the `id` its route names, in the `workspace` a link names it under, pushed on the tab it was opened from.

import { useLocalSearchParams } from "expo-router";
import { AutomationPageScreen } from "../../../../../../screens/automation-page-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../../screen-boundary.js";

export default function AutomationScreen() {
  const { id = "", workspace = "" } = useLocalSearchParams<{ id: string; workspace: string }>();

  return (
    <AutomationPageScreen automationId={id} workspace={workspace === "" ? undefined : workspace} />
  );
}
