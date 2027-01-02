import { attachmentTelemetryOver } from "./attachment-telemetry.js";
import { sentryMetrics } from "./crash-reports.js";
import { hostConnected } from "./host/host-connected.js";
import { APP_BUILD } from "./installed-build.js";
import { captureAppEvent } from "./session-replay.js";

export const attachmentTelemetry = attachmentTelemetryOver({
  capture: captureAppEvent,
  metrics: sentryMetrics,
  connected: hostConnected,
  build: APP_BUILD,
});
