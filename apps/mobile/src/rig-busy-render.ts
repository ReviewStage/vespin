import { launchBusyRender } from "./host/launch-arguments.js";

const BUSY_MS = launchBusyRender();

export function rigBusyRender(writing: boolean): void {
  if (BUSY_MS === undefined || !writing) return;
  const until = performance.now() + BUSY_MS;

  while (performance.now() < until) {}
}
