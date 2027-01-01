import { keepDroppedOpen } from "./crash-reports.js";
import { droppedOpens } from "./dropped-opens.js";
import { APP_BUILD } from "./installed-build.js";
import { captureAppEvent } from "./session-replay.js";

export const tellDroppedOpen = droppedOpens({
  keep: keepDroppedOpen,
  capture: captureAppEvent,
  build: APP_BUILD,
});
