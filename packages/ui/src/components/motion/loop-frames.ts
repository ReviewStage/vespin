import { useSyncExternalStore } from "react";
import typingDots from "./typing-dots.png";
import workingBreath from "./working-breath.png";

export const LOOP_FRAMES = {
  WORKING_BREATH: "working-breath",
  TYPING_DOTS: "typing-dots",
} as const;

type LoopFrames = (typeof LOOP_FRAMES)[keyof typeof LOOP_FRAMES];

const FRAMES_ADDRESS: Readonly<Record<LoopFrames, string>> = {
  [LOOP_FRAMES.WORKING_BREATH]: workingBreath,
  [LOOP_FRAMES.TYPING_DOTS]: typingDots,
};

const asked = new Set<LoopFrames>();

const loaded = new Set<LoopFrames>();

const listeners = new Set<() => void>();

function settleLoaded(frames: LoopFrames): void {
  loaded.add(frames);

  for (const listener of listeners) listener();
}

function loadOnce(frames: LoopFrames): void {
  if (asked.has(frames)) return;

  asked.add(frames);

  const image = new Image();
  image.addEventListener("load", () => settleLoaded(frames), { once: true });
  image.src = FRAMES_ADDRESS[frames];
}

export function useLoopFramesLoaded(frames: LoopFrames): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      loadOnce(frames);

      return () => listeners.delete(listener);
    },
    () => loaded.has(frames),
    () => false,
  );
}
