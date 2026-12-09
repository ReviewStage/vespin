import { useSyncExternalStore } from "react";

export const LOOP_FRAMES = {
  WORKING_BREATH: "--ui-working-breath-frames",
  TYPING_DOTS: "--ui-typing-dots-frames",
} as const;

type LoopFrames = (typeof LOOP_FRAMES)[keyof typeof LOOP_FRAMES];

const FRAMES_ADDRESS = /^url\(\s*(["']?)(.+)\1\s*\)$/u;

const asked = new Set<LoopFrames>();

const loaded = new Set<LoopFrames>();

const listeners = new Set<() => void>();

function framesAddress(frames: LoopFrames): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue(frames).trim();

  return FRAMES_ADDRESS.exec(value)?.[2];
}

function settleLoaded(frames: LoopFrames): void {
  loaded.add(frames);

  for (const listener of listeners) listener();
}

function loadOnce(frames: LoopFrames): void {
  if (asked.has(frames)) return;

  asked.add(frames);
  const address = framesAddress(frames);

  if (address === undefined) return;

  const image = new Image();
  image.addEventListener("load", () => settleLoaded(frames), { once: true });
  image.src = address;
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
