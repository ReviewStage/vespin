// index.tsx -- the workspace's automations: an iPad's Automations place, under its large title, and on an iPhone a page Home's Automations row pushes on the tab's own stack.

import { AutomationsScreen } from "../../../../../screens/automation-screens.js";

export { ScreenBoundary as ErrorBoundary } from "../../../../../screen-boundary.js";

export default function AutomationsTabScreen() {
  return <AutomationsScreen />;
}
