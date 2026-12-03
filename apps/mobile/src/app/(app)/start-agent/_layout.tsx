// _layout.tsx -- the sheet's own stack (`sheet-stack.tsx`), so its bar takes the sheet's light or dark, with the door New agent lends its model choices to its Model page through (`model-page-door.tsx`).

import { SheetStack } from "../../../sheet-stack.js";
import { ModelPageProvider } from "../../../tasks/model-page-door.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

export default function StartAgentLayout() {
  return (
    <ModelPageProvider>
      <SheetStack />
    </ModelPageProvider>
  );
}
