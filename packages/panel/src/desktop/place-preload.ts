import { IDLE_TIMEOUT_MS, useWhenIdle } from "../use-when-idle.js";

export function usePlacePreload(preload: (() => void) | undefined): (() => void) | undefined {
  useWhenIdle(preload, IDLE_TIMEOUT_MS.PREFETCH);

  return preload;
}
