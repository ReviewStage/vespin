import { useCallback, useSyncExternalStore } from "react";

export const LOOP_FRAMES = {
  WORKING_BREATH: "--ui-working-breath-frames",
  TYPING_DOTS: "--ui-typing-dots-frames",
} as const;

type LoopFrames = (typeof LOOP_FRAMES)[keyof typeof LOOP_FRAMES];

const FRAMES_ADDRESS = /^url\(\s*(["']?)(.+)\1\s*\)$/u;

const asked = new Set<LoopFrames>();

const loaded = new Set<LoopFrames>();

const listeners = new Set<() => void>();

function declaringSheet(rules: CSSRuleList, frames: LoopFrames): CSSStyleSheet | undefined {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule && rule.style.getPropertyValue(frames) !== "") {
      return rule.parentStyleSheet ?? undefined;
    }

    if (rule instanceof CSSGroupingRule) {
      const sheet = declaringSheet(rule.cssRules, frames);

      if (sheet !== undefined) return sheet;
    }
  }

  return undefined;
}

function readableRules(sheet: CSSStyleSheet): CSSRuleList | undefined {
  try {
    return sheet.cssRules;
  } catch {
    return undefined;
  }
}

function sheetBase(frames: LoopFrames): string {
  for (const sheet of document.styleSheets) {
    const rules = readableRules(sheet);

    if (sheet.href !== null && rules !== undefined && declaringSheet(rules, frames) !== undefined) {
      return sheet.href;
    }
  }

  return document.baseURI;
}

function framesAddress(frames: LoopFrames): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue(frames).trim();
  const written = FRAMES_ADDRESS.exec(value)?.[2];

  if (written === undefined) return undefined;

  return new URL(written, written.startsWith(".") ? sheetBase(frames) : document.baseURI).href;
}

function settleLoaded(frames: LoopFrames): void {
  loaded.add(frames);

  for (const listener of listeners) listener();
}

function loadOnce(frames: LoopFrames): void {
  if (asked.has(frames)) return;

  const address = framesAddress(frames);

  if (address === undefined) return;

  asked.add(frames);

  const image = new Image();
  image.addEventListener("load", () => settleLoaded(frames), { once: true });
  image.addEventListener("error", () => asked.delete(frames), { once: true });
  image.src = address;
}

export function useLoopFramesLoaded(frames: LoopFrames): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      listeners.add(listener);
      loadOnce(frames);

      return () => listeners.delete(listener);
    },
    [frames],
  );

  return useSyncExternalStore(
    subscribe,
    () => loaded.has(frames),
    () => false,
  );
}
