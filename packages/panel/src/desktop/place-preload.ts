import { IDLE_TIMEOUT_MS, useWhenIdle } from "../use-when-idle.js";

export function usePlacePreload(preload: () => void, offered: boolean): (() => void) | undefined {
  useWhenIdle(() => {
    if (offered) preload();
  }, IDLE_TIMEOUT_MS.PREFETCH);

  return offered ? preload : undefined;
}
