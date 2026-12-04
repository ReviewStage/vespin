import { PromptPickProvider } from "../../../automations/prompt-pick.js";
import { SheetStack } from "../../../sheet-stack.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function AutomationEditorLayout() {
  return (
    <PromptPickProvider>
      <SheetStack />
    </PromptPickProvider>
  );
}
