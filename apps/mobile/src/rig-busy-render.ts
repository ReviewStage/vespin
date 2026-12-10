import { launchBusyRender } from "./host/launch-arguments.js";

const BUSY_MS = launchBusyRender();

let busyRender: ((writing: boolean) => void) | undefined;

if (BUSY_MS !== undefined) {
  void import("./dev/busy-render.js").then((dev) => {
    busyRender = dev.busyRenderFor(BUSY_MS);
  });
}

export function rigBusyRender(writing: boolean): void {
  busyRender?.(writing);
}
