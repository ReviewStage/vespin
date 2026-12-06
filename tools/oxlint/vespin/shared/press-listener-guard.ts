import { type Baseline, readBaseline } from "./baseline.ts";

export const PRESS_LISTENER_GUARD_RULE = "vespin/no-document-press-listener";

export const PRESS_EVENTS: ReadonlySet<string> = new Set([
  "pointerdown",
  "mousedown",
  "touchstart",
  "click",
  "auxclick",
]);

export const WINDOW_GLOBALS: ReadonlySet<string> = new Set(["document", "window", "globalThis"]);
export const WINDOW_OF_ELEMENT: ReadonlySet<string> = new Set(["ownerDocument", "defaultView"]);

export const PRESS_LISTENER_BASELINE: Baseline = readBaseline("press-listener-baseline.json");
