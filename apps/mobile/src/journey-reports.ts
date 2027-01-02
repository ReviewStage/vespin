import { hostConnected } from "./host/host-connected.js";
import { APP_BUILD } from "./installed-build.js";
import { watchJourneysOver } from "./journey-results.js";
import { captureAppEvent } from "./session-replay.js";

export const watchJourneys = watchJourneysOver({
  capture: captureAppEvent,
  connected: hostConnected,
  build: APP_BUILD,
});
