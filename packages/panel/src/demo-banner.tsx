import { DemoBanner } from "./demo-bar.js";
import { DEMO_WEB_PATH, selectDemoRun } from "./demo-run.js";
import { TopStrip } from "./top-strip.js";
import { useAppStateSlice } from "./use-app-state.js";

export function DemoStrip(): React.JSX.Element | null {
  if (useAppStateSlice(selectDemoRun) !== true) return null;

  return (
    <TopStrip>
      <DemoBanner webHref={DEMO_WEB_PATH} />
    </TopStrip>
  );
}
