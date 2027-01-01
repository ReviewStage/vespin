import { APP_BUILD } from "./installed-build.js";
import { networkNow } from "./network-context.js";
import { offlineRefusedCounts } from "./offline-refused.js";
import { captureAppEvent } from "./session-replay.js";
import { placeShownAt } from "./shown-screen.js";

export const countOfflineRefused = offlineRefusedCounts({
  capture: captureAppEvent,
  network: networkNow,
  place: () => placeShownAt(performance.now()),
  build: APP_BUILD,
});
