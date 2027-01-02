import type { ShownFailureReport } from "@repo/features/shown-failure";
import { traceShownFailure } from "./crash-reports.js";
import { failureCountsOver } from "./failure-counts.js";
import { APP_BUILD } from "./installed-build.js";
import { captureAppEvent } from "./session-replay.js";
import { placeShownAt } from "./shown-screen.js";

export const failureCounts = failureCountsOver({
  capture: captureAppEvent,
  context: () => {
    const { screen } = placeShownAt(performance.now());

    return { ...(screen === undefined ? undefined : { screen }), ...APP_BUILD };
  },
});

export function reportShownFailure(report: ShownFailureReport): void {
  traceShownFailure(report);
  failureCounts.failureShown(report);
}
