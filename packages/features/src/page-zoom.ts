import { Schema as EffectSchema } from "effect";

const PAGE_ZOOM_TYPE = "app-page-zoom";

export const PAGE_ZOOM_KEY = {
  IN: "in",
  OUT: "out",
  ACTUAL: "actual",
} as const;

export type PageZoomKey = (typeof PAGE_ZOOM_KEY)[keyof typeof PAGE_ZOOM_KEY];

export const PAGE_ZOOM_ACTUAL = 1;

const PAGE_ZOOM_MIN = 0.5;
const PAGE_ZOOM_MAX = 3;

const PAGE_ZOOM_STEPS = [
  PAGE_ZOOM_MIN,
  0.67,
  0.75,
  0.8,
  0.9,
  PAGE_ZOOM_ACTUAL,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  PAGE_ZOOM_MAX,
] as const;

const PINCH_DELTA_LIMIT = 10;

const PINCH_RATE = 0.01;

export interface PageZoomTell {
  readonly type: typeof PAGE_ZOOM_TYPE;
  readonly zoom: number;
}

export const pageZoomAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_ZOOM_TYPE),
    ask: EffectSchema.Literal(true),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_ZOOM_TYPE),
    key: EffectSchema.Literals(Object.values(PAGE_ZOOM_KEY)),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_ZOOM_TYPE),
    pinch: EffectSchema.Finite.check(
      EffectSchema.isGreaterThanOrEqualTo(-PINCH_DELTA_LIMIT),
      EffectSchema.isLessThanOrEqualTo(PINCH_DELTA_LIMIT),
    ),
  }),
]);

export function pageZoomTell(zoom: number): PageZoomTell {
  return { type: PAGE_ZOOM_TYPE, zoom };
}

function clampZoom(zoom: number): number {
  return Math.min(Math.max(zoom, PAGE_ZOOM_MIN), PAGE_ZOOM_MAX);
}

export function pageZoomAfter(zoom: number, key: PageZoomKey): number {
  if (key === PAGE_ZOOM_KEY.ACTUAL) return PAGE_ZOOM_ACTUAL;
  const near = 0.001;

  if (key === PAGE_ZOOM_KEY.IN)
    return PAGE_ZOOM_STEPS.find((step) => step > zoom + near) ?? PAGE_ZOOM_MAX;

  return PAGE_ZOOM_STEPS.findLast((step) => step < zoom - near) ?? PAGE_ZOOM_MIN;
}

export function pageZoomPinched(zoom: number, delta: number): number {
  return clampZoom(zoom * Math.exp(-delta * PINCH_RATE));
}

export function pageZoomMoves(zoom: number, key: PageZoomKey): boolean {
  return pageZoomAfter(zoom, key) !== zoom;
}

export function pageZoomWords(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

export const PAGE_ZOOM_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_ZOOM_TYPE)};
  const MIN = ${PAGE_ZOOM_MIN};
  const MAX = ${PAGE_ZOOM_MAX};
  const LIMIT = ${PINCH_DELTA_LIMIT};
  const KEYS = { "=": ${JSON.stringify(PAGE_ZOOM_KEY.IN)}, "+": ${JSON.stringify(PAGE_ZOOM_KEY.IN)}, "-": ${JSON.stringify(PAGE_ZOOM_KEY.OUT)}, "0": ${JSON.stringify(PAGE_ZOOM_KEY.ACTUAL)} };
  let zoom = 1;
  // Whether a tab sizes this page; a page drawn in words has none, so its keys and wheel are left to the window.
  let sized = false;

  const post = (message) => parent.postMessage(Object.assign({ type: TYPE }, message), "*");

  const draw = (next) => {
    if (typeof next !== "number" || !(next >= MIN && next <= MAX) || next === zoom) return;
    const ratio = next / zoom;
    const x = scrollX;
    const y = scrollY;
    zoom = next;
    document.documentElement.style.zoom = next === 1 ? "" : String(next);
    scrollTo(x * ratio, y * ratio);
  };

  addEventListener("message", (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (data === null || typeof data !== "object" || data.type !== TYPE) return;
    sized = true;
    draw(data.zoom);
  });

  addEventListener("keydown", (event) => {
    if (!sized || event.metaKey === event.ctrlKey || event.altKey) return;
    const key = Object.prototype.hasOwnProperty.call(KEYS, event.key) ? KEYS[event.key] : undefined;
    if (key === undefined) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    post({ key });
  }, true);

  addEventListener("wheel", (event) => {
    if (!sized || !event.ctrlKey) return;
    event.preventDefault();
    post({ pinch: Math.max(-LIMIT, Math.min(LIMIT, event.deltaY)) });
  }, { capture: true, passive: false });

  post({ ask: true });
})();`;
