import { useEffect, useState } from "react";

const TICK_MS = 1000;

export function useTickingNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!ticking) return;
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);

    return () => clearInterval(tick);
  }, [ticking]);

  return now;
}
