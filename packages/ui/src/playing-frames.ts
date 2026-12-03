import { useEffect, useRef } from "react";

export function usePlayingFrames(playing: boolean, onFrame: () => void): void {
  const latest = useRef(onFrame);
  latest.current = onFrame;

  useEffect(() => {
    if (!playing) return;

    let frame = requestAnimationFrame(function step() {
      latest.current();
      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [playing]);
}
