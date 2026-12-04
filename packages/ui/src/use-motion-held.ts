import { Predicate } from "effect";
import { useEffect, useState } from "react";
import { motionHeld } from "./motion-timing.js";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function listenToMotionSetting(heard: () => void): () => void {
  if (typeof window === "undefined" || !Predicate.isFunction(window.matchMedia)) {
    return () => undefined;
  }

  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", heard);

  return () => query.removeEventListener("change", heard);
}

export function useMotionHeld(): boolean {
  const [held, setHeld] = useState(() => typeof document === "undefined" || motionHeld());

  useEffect(() => {
    const update = () => setHeld(motionHeld());
    update();

    return listenToMotionSetting(update);
  }, []);

  return held;
}
