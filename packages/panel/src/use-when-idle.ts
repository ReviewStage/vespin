import { afterPaint } from "@repo/ui/after-paint";
import { useEffect, useRef } from "react";

export const IDLE_TIMEOUT_MS = {
  SESSION_REPLAY: 3000,
  PREFETCH: 5000,
  TIP: 5000,
} as const;

export function useWhenIdle(work: (() => void) | undefined, timeoutMs: number): void {
  const latest = useRef(work);
  const offered = work !== undefined;
  useEffect(() => {
    latest.current = work;
  }, [work]);
  useEffect(() => {
    if (!offered) return;
    const run = () => latest.current?.();

    if ("requestIdleCallback" in globalThis) {
      const handle = globalThis.requestIdleCallback(run, { timeout: timeoutMs });

      return () => globalThis.cancelIdleCallback(handle);
    }

    return afterPaint(run);
  }, [timeoutMs, offered]);
}
