import { DemoBanner } from "@repo/ui";
import { DEMO_SIGN_IN, resetDemo, selectDemoRun } from "./demo-run.js";
import { TopStrip } from "./top-strip.js";
import { useAppStateSlice } from "./use-app-state.js";

export function DemoStrip(): React.JSX.Element | null {
  if (useAppStateSlice(selectDemoRun) !== true) return null;

  return (
    <TopStrip>
      <DemoBanner signInHref={DEMO_SIGN_IN.PATH} onReset={resetDemo} />
    </TopStrip>
  );
}
