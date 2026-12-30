import { afterPaint } from "@repo/ui/after-paint";
import { useEffect, useRef } from "react";

export const IDLE_TIMEOUT_MS = {
  SENTRY: 2000,
  SESSION_RECORDER: 3000,
  PREFETCH: 5000,
  TIP: 5000,
} as const;

export function whenIdle(work: () => void, timeoutMs: number): () => void {
  if ("requestIdleCallback" in globalThis) {
    const handle = globalThis.requestIdleCallback(work, { timeout: timeoutMs });

    return () => globalThis.cancelIdleCallback(handle);
  }

  return afterPaint(work);
}

export function useWhenIdle(work: (() => void) | undefined, timeoutMs: number): void {
  const latest = useRef(work);
  const offered = work !== undefined;
  useEffect(() => {
    latest.current = work;
  }, [work]);
  useEffect(() => {
    if (!offered) return;

    return whenIdle(() => latest.current?.(), timeoutMs);
  }, [timeoutMs, offered]);
}
