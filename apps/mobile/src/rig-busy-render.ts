import { launchBusyRender } from "./host/launch-arguments.js";

type BusyRender = (writing: boolean) => void;

function loadBusyRender(): BusyRender | undefined {
  const busyMs = launchBusyRender();

  if (busyMs === undefined) return undefined;
  const dev: typeof import("./dev/busy-render.js") = require("./dev/busy-render.js");

  return dev.busyRenderFor(busyMs);
}

const busyRender = loadBusyRender();

export function rigBusyRender(writing: boolean): void {
  busyRender?.(writing);
}
