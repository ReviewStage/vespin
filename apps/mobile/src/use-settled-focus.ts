import { useEffect, useState } from "react";

const SETTLE_TIMEOUT = 600;

export function useSettledFocus(focused: boolean): boolean {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!focused) return setSettled(false);
    const idle = requestIdleCallback(() => setSettled(true), { timeout: SETTLE_TIMEOUT });

    return () => cancelIdleCallback(idle);
  }, [focused]);

  return focused && settled;
}
