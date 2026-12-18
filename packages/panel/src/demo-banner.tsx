import { DemoBanner } from "@repo/ui";
import { DEMO_SIGN_IN_PATH, DEMO_WEB_PATH, resetDemo, selectDemoRun } from "./demo-run.js";
import { TopStrip } from "./top-strip.js";
import { useAppStateSlice } from "./use-app-state.js";

export function DemoStrip(): React.JSX.Element | null {
  if (useAppStateSlice(selectDemoRun) !== true) return null;

  return (
    <TopStrip>
      <DemoBanner signInHref={DEMO_SIGN_IN_PATH} webHref={DEMO_WEB_PATH} onReset={resetDemo} />
    </TopStrip>
  );
}
