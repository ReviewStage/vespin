import { crashReportsModule } from "./crash-reports-module.js";
import { LAUNCH_PHASE, launchStartedAt, noteLaunchPhaseAt } from "./launch-phases.js";

export const FIRST_FRAME_WAIT_MS = 5000;

function sinceStarted(shownAt: number): number | undefined {
  const startedAt = launchStartedAt();

  return startedAt === undefined ? undefined : shownAt - startedAt;
}

export function timeFirstFrame(): () => void {
  let live = true;

  const settle = (ms: number | undefined) => {
    if (live) noteLaunchPhaseAt(LAUNCH_PHASE.FIRST_FRAME, ms);
  };

  const given = setTimeout(() => settle(undefined), FIRST_FRAME_WAIT_MS);

  crashReportsModule.nextFrameShownAt().then(
    (shownAt) => settle(sinceStarted(shownAt)),
    (cause: unknown) => {
      console.error("The launch's first frame could not be timed.", cause);
      settle(undefined);
    },
  );

  return () => {
    live = false;
    clearTimeout(given);
  };
}
