import { networkConnected } from "@repo/host/app-state";
import { attachmentTelemetryOver } from "./attachment-telemetry.js";
import { sentryMetrics } from "./crash-reports.js";
import { appState } from "./host/use-app-state.js";
import { APP_BUILD } from "./installed-build.js";
import { captureAppEvent } from "./session-replay.js";

export const attachmentTelemetry = attachmentTelemetryOver({
  capture: captureAppEvent,
  metrics: sentryMetrics,
  connected: () => {
    const state = appState.now();

    return state === undefined || networkConnected(state.network);
  },
  build: APP_BUILD,
});
