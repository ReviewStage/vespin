import { Schema as EffectSchema } from "effect";
import { PAGE_FRACTION_SCRIPT, pageFractionSchema } from "./page-fraction.js";
import { PAGE_THEME_VARIABLE, PAGE_THEME_WORN_EVENT } from "./page-theme.js";
import { HEADING_ANCHOR_DROPPED } from "./section-anchor.js";

export const PAGE_OUTLINE_TYPE = "app-page-outline";

export const PAGE_OUTLINE_ACT = {
  ASK: "ask",
  JUMP: "jump",
  REVEAL: "reveal",
} as const;

export const PAGE_OUTLINE_EVENT = {
  OUTLINE: "outline",
  CURRENT: "current",
} as const;

export const PAGE_OUTLINE_MAX_HEADINGS = 120;

export const PAGE_OUTLINE_MAX_LABEL_CHARS = 200;

const PAGE_OUTLINE_HEADING_LEVEL = [1, 2, 3] as const;

type PageOutlineHeadingLevel = (typeof PAGE_OUTLINE_HEADING_LEVEL)[number];

export interface PageOutlineHeading {
  readonly key: string;
  readonly words: string;
  readonly level: PageOutlineHeadingLevel;
  readonly at?: number;
}

export type PageOutlineAsk =
  | { readonly type: typeof PAGE_OUTLINE_TYPE; readonly act: typeof PAGE_OUTLINE_ACT.ASK }
  | {
      readonly type: typeof PAGE_OUTLINE_TYPE;
      readonly act: typeof PAGE_OUTLINE_ACT.JUMP;
      readonly key: string;
      readonly smooth: boolean;
    }
  | {
      readonly type: typeof PAGE_OUTLINE_TYPE;
      readonly act: typeof PAGE_OUTLINE_ACT.REVEAL;
      readonly anchor: string;
      readonly smooth: boolean;
    };

const pageOutlineHeadingSchema = EffectSchema.Struct({
  key: EffectSchema.String,
  words: EffectSchema.String.check(EffectSchema.isMaxLength(PAGE_OUTLINE_MAX_LABEL_CHARS)),
  level: EffectSchema.Literals(PAGE_OUTLINE_HEADING_LEVEL),
  at: EffectSchema.optionalKey(pageFractionSchema),
});

export const pageOutlineAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_OUTLINE_TYPE),
    kind: EffectSchema.Literal(PAGE_OUTLINE_EVENT.OUTLINE),
    headings: EffectSchema.Array(pageOutlineHeadingSchema).check(
      EffectSchema.isMaxLength(PAGE_OUTLINE_MAX_HEADINGS),
    ),
    current: EffectSchema.Union([EffectSchema.String, EffectSchema.Null]),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_OUTLINE_TYPE),
    kind: EffectSchema.Literal(PAGE_OUTLINE_EVENT.CURRENT),
    current: EffectSchema.Union([EffectSchema.String, EffectSchema.Null]),
  }),
]);

const SPACING = /\s+/gu;

export function hasPageOutline(headings: readonly PageOutlineHeading[]): boolean {
  return headings.length > 0;
}

export function normalizeHeadingWords(text: string): string {
  return text.replace(SPACING, " ").trim().slice(0, PAGE_OUTLINE_MAX_LABEL_CHARS);
}

export const PAGE_OUTLINE_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_OUTLINE_TYPE)};
  const ASK = ${JSON.stringify(PAGE_OUTLINE_ACT.ASK)};
  const JUMP = ${JSON.stringify(PAGE_OUTLINE_ACT.JUMP)};
  const REVEAL = ${JSON.stringify(PAGE_OUTLINE_ACT.REVEAL)};
  const ANCHOR_DROPPED = new RegExp(${JSON.stringify(HEADING_ANCHOR_DROPPED.source)}, ${JSON.stringify(HEADING_ANCHOR_DROPPED.flags)});
  const ANCHORED = "h1, h2, h3, h4, h5, h6";
  const LIT = "color-mix(in srgb, var(${PAGE_THEME_VARIABLE.ACCENT}) 18%, transparent)";
  const LIT_HOLD = 1200;
  const LIT_FADE = 460;
  const EVENT_OUTLINE = ${JSON.stringify(PAGE_OUTLINE_EVENT.OUTLINE)};
  const EVENT_CURRENT = ${JSON.stringify(PAGE_OUTLINE_EVENT.CURRENT)};
  const MAX_HEADINGS = ${PAGE_OUTLINE_MAX_HEADINGS};
  const MAX_LABEL = ${PAGE_OUTLINE_MAX_LABEL_CHARS};
  const CURRENT_LINE = 0.3;
  const END_SLACK = 2;
  const REVEAL_MARGIN = 16;
  const LANDING_WAIT = 700;
  const SCROLL_QUIET = 150;
  const RELEASES = ["wheel", "touchstart", "pointerdown", "keydown"];

  let elements = [];
  let lastHeadings = [];
  let lastSignature = "";
  let lastCurrent = null;
  let held = undefined;
  let settled = false;
  let frame = 0;
  let scrollFrame = 0;
  let stopLanding = () => undefined;
  let asked = undefined;

  const post = (message) => parent.postMessage(Object.assign({ type: TYPE }, message), "*");
  ${PAGE_FRACTION_SCRIPT}

  const visible = (element) => {
    if (element.hidden || element.getClientRects().length === 0) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
  };

  const readHeadings = (root) => {
    const found = [];
    const items = [];
    for (const element of root.querySelectorAll("h1, h2, h3")) {
      if (items.length >= MAX_HEADINGS) break;
      if (!visible(element)) continue;
      const words = (element.textContent || "").replace(/\\s+/g, " ").trim().slice(0, MAX_LABEL);
      if (words === "") continue;
      const level = Number(element.tagName.charAt(1));
      if (level !== 1 && level !== 2 && level !== 3) continue;
      const key = String(items.length);
      found.push(element);
      items.push({ key, words, level, at: fractionOf(element) });
    }
    return { found, items };
  };

  const anchorOf = (words) => words.toLowerCase().replace(ANCHOR_DROPPED, "").replace(/ /g, "-");

  const giveAnchors = (root) => {
    const taken = new Map();
    for (const element of root.querySelectorAll("[id]")) taken.set(element.id.toLowerCase(), 0);
    for (const element of root.querySelectorAll(ANCHORED)) {
      if (element.id !== "") continue;
      const spelled = anchorOf((element.textContent || "").replace(/\\s+/g, " ").trim());
      if (spelled === "") continue;
      let anchor = spelled;
      while (taken.has(anchor)) {
        const count = (taken.get(spelled) || 0) + 1;
        taken.set(spelled, count);
        anchor = spelled + "-" + count;
      }
      taken.set(anchor, 0);
      element.id = anchor;
    }
  };

  const anchored = (anchor) => {
    for (const element of document.querySelectorAll("[id]")) {
      if (element.id.toLowerCase() === anchor) return element;
    }
    return undefined;
  };

  const light = (element) => {
    if (typeof element.animate !== "function") return;
    const lit = { backgroundColor: LIT, boxShadow: "0 0 0 6px " + LIT, borderRadius: "6px" };
    const out = { backgroundColor: "transparent", boxShadow: "0 0 0 6px transparent", borderRadius: "6px" };
    const whole = LIT_HOLD + LIT_FADE;
    element.animate([lit, Object.assign({ offset: LIT_HOLD / whole }, lit), out], { duration: whole, easing: "ease-out" });
  };

  const currentAt = () => {
    if (elements.length === 0) return null;
    if (held !== undefined && held < elements.length) return String(held);
    const line = innerHeight * CURRENT_LINE;
    const bottom = innerHeight;
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - END_SLACK;
    let passed = -1;
    let shown = -1;
    for (let at = 0; at < elements.length; at++) {
      const top = elements[at].getBoundingClientRect().top;
      if (top <= line) passed = at;
      if (atEnd && top < bottom) shown = at;
    }
    const chosen = atEnd ? Math.max(passed, shown) : passed;
    return chosen < 0 ? null : String(chosen);
  };

  const scan = (force) => {
    frame = 0;
    const root = document.body;
    if (root === null) return;
    giveAnchors(root);
    const { found, items } = readHeadings(root);
    elements = found;
    const current = currentAt();
    const signature = items.map((item) => item.level + ":" + item.at + ":" + item.words).join("\\n");
    if (force || signature !== lastSignature) {
      lastHeadings = items;
      lastSignature = signature;
      lastCurrent = current;
      post({ kind: EVENT_OUTLINE, headings: items, current });
    } else if (current !== lastCurrent) {
      lastCurrent = current;
      post({ kind: EVENT_CURRENT, current });
    }
  };

  const soon = () => {
    if (frame === 0) frame = requestAnimationFrame(() => scan(false));
  };

  const syncCurrent = () => {
    scrollFrame = 0;
    const current = currentAt();
    if (current !== lastCurrent) {
      lastCurrent = current;
      post({ kind: EVENT_CURRENT, current });
    }
  };

  const soonScroll = () => {
    if (scrollFrame === 0) scrollFrame = requestAnimationFrame(syncCurrent);
  };

  const release = () => {
    if (held === undefined) return;
    held = undefined;
    soonScroll();
  };

  const landAfterScroll = (landed) => {
    let waiting = true;
    const stop = () => {
      waiting = false;
      removeEventListener("scrollend", finish);
      removeEventListener("scroll", wait);
      clearTimeout(timer);
    };
    const finish = () => {
      if (!waiting) return;
      stop();
      landed();
    };
    let timer = setTimeout(finish, LANDING_WAIT);
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(finish, SCROLL_QUIET);
    };
    addEventListener("scrollend", finish);
    addEventListener("scroll", wait, { passive: true });
    return stop;
  };

  const landOn = (element, smooth, at) => {
    for (let node = element.parentElement; node !== null; node = node.parentElement) {
      if (node.tagName.toUpperCase() === "DETAILS" && !node.open) node.open = true;
    }
    const top = Math.max(0, scrollY + element.getBoundingClientRect().top - REVEAL_MARGIN);
    stopLanding();
    held = at < 0 ? undefined : at;
    settled = false;
    scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    stopLanding = landAfterScroll(() => {
      settled = true;
    });
    if (at < 0) return;
    const next = String(at);
    if (next !== lastCurrent) {
      lastCurrent = next;
      post({ kind: EVENT_CURRENT, current: next });
    }
  };

  const jump = (key, smooth) => {
    const at = Number(key);
    const element = Number.isInteger(at) ? elements[at] : undefined;
    if (element !== undefined) landOn(element, smooth, at);
  };

  const reveal = (anchor, smooth) => {
    if (document.body !== null) giveAnchors(document.body);
    const element = anchored(anchor);
    if (element === undefined) {
      if (document.readyState !== "complete") {
        asked = { anchor, smooth };
        return;
      }
      asked = undefined;
      stopLanding();
      held = undefined;
      scrollTo({ top: 0 });
      return;
    }
    asked = undefined;
    landOn(element, smooth, elements.indexOf(element));
    light(element);
  };

  const watch = () => {
    scan(true);
    const root = document.body;
    if (root !== null) {
      const changed = new MutationObserver(soon);
      changed.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
      if (typeof ResizeObserver === "function") {
        const sized = new ResizeObserver(soon);
        sized.observe(root);
      }
    }
    addEventListener("scroll", () => {
      if (settled) release();
      soonScroll();
    }, { passive: true });
    addEventListener("scroll", (event) => {
      if (event.target !== document) soon();
    }, { passive: true, capture: true });
    addEventListener("resize", soonScroll, { passive: true });
    for (const kind of RELEASES) addEventListener(kind, release, { passive: true });
  };

  addEventListener("message", (event) => {
    if (event.source !== parent) return;
    const ask = event.data;
    if (ask === null || typeof ask !== "object" || ask.type !== TYPE) return;
    if (ask.act === ASK) {
      if (document.body === null) return;
      if (lastSignature === "") scan(true);
      else post({ kind: EVENT_OUTLINE, headings: lastHeadings, current: lastCurrent });
    } else if (ask.act === JUMP && typeof ask.key === "string") {
      jump(ask.key, ask.smooth === true);
    } else if (ask.act === REVEAL && typeof ask.anchor === "string") {
      reveal(ask.anchor.toLowerCase(), ask.smooth === true);
    }
  });

  if (document.readyState === "loading") addEventListener("DOMContentLoaded", watch, { once: true });
  else watch();
  addEventListener("load", () => {
    scan(false);
    if (asked !== undefined) reveal(asked.anchor, asked.smooth);
  }, { once: true });
  addEventListener(${JSON.stringify(PAGE_THEME_WORN_EVENT)}, () => {
    if (document.readyState !== "loading") soon();
  });
})();`;
