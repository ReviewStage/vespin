import { PRESENCE } from "@repo/features/presence-wire";
import { ACT_KIND } from "@repo/host/acts";
import { Clock, Context } from "effect";
import { useEffect } from "react";
import { tellAct } from "./act.js";
import { rendererServicesNow } from "./renderer-runtime.js";

const ACTIVITY_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel", "focus"] as const;

function clockNow(): number {
  return Context.get(rendererServicesNow(), Clock.Clock).currentTimeMillisUnsafe();
}

export function useActiveBeat(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) return undefined;
    let lastSent = Number.NEGATIVE_INFINITY;

    const used = () => {
      const now = clockNow();

      if (now - lastSent < PRESENCE.BEAT_EVERY_MS) return;
      lastSent = now;
      tellAct(ACT_KIND.ACCOUNT_ACTIVE);
    };

    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, used, { capture: true, passive: true });
    }

    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, used, { capture: true });
      }
    };
  }, [signedIn]);
}
