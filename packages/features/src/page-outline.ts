import { Schema as EffectSchema } from "effect";
import { PAGE_THEME_WORN_EVENT } from "./page-theme.js";

export const PAGE_OUTLINE_TYPE = "app-page-outline";

export const PAGE_OUTLINE_ACT = {
  ASK: "ask",
  JUMP: "jump",
} as const;

export const PAGE_OUTLINE_EVENT = {
  OUTLINE: "outline",
  CURRENT: "current",
} as const;

export const PAGE_OUTLINE_MIN_HEADINGS = 3;

export const PAGE_OUTLINE_MAX_HEADINGS = 120;

export const PAGE_OUTLINE_MAX_LABEL_CHARS = 200;

const PAGE_OUTLINE_WORDS_PER_MINUTE = 200;

const PAGE_OUTLINE_HEADING_LEVEL = [1, 2, 3] as const;

type PageOutlineHeadingLevel = (typeof PAGE_OUTLINE_HEADING_LEVEL)[number];

export interface PageOutlineHeading {
  readonly key: string;
  readonly words: string;
  readonly level: PageOutlineHeadingLevel;
}

export interface PageReadTime {
  readonly minutes: number;
  readonly wordCount: number;
  readonly label: string;
  readonly detail: string;
}

export type PageOutlineAsk =
  | { readonly type: typeof PAGE_OUTLINE_TYPE; readonly act: typeof PAGE_OUTLINE_ACT.ASK }
  | {
      readonly type: typeof PAGE_OUTLINE_TYPE;
      readonly act: typeof PAGE_OUTLINE_ACT.JUMP;
      readonly key: string;
      readonly smooth: boolean;
    };

const pageOutlineHeadingSchema = EffectSchema.Struct({
  key: EffectSchema.String,
  words: EffectSchema.String.check(EffectSchema.isMaxLength(PAGE_OUTLINE_MAX_LABEL_CHARS)),
  level: EffectSchema.Literals(PAGE_OUTLINE_HEADING_LEVEL),
});

export const pageOutlineAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_OUTLINE_TYPE),
    kind: EffectSchema.Literal(PAGE_OUTLINE_EVENT.OUTLINE),
    headings: EffectSchema.Array(pageOutlineHeadingSchema).check(
      EffectSchema.isMaxLength(PAGE_OUTLINE_MAX_HEADINGS),
    ),
    wordCount: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
    current: EffectSchema.Union([EffectSchema.String, EffectSchema.Null]),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(PAGE_OUTLINE_TYPE),
    kind: EffectSchema.Literal(PAGE_OUTLINE_EVENT.CURRENT),
    current: EffectSchema.Union([EffectSchema.String, EffectSchema.Null]),
  }),
]);

const WORD_RUN = /\S+/gu;

const SPACING = /\s+/gu;

const WORD_COUNT_FORMAT = new Intl.NumberFormat("en-US");

export function hasPageOutline(headings: readonly PageOutlineHeading[]): boolean {
  return headings.length >= PAGE_OUTLINE_MIN_HEADINGS;
}

export function countPageWords(text: string): number {
  const matches = text.match(WORD_RUN);

  return matches === null ? 0 : matches.length;
}

export function normalizeHeadingWords(text: string): string {
  return text.replace(SPACING, " ").trim().slice(0, PAGE_OUTLINE_MAX_LABEL_CHARS);
}

export function pageReadTimeMinutes(wordCount: number): number | undefined {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return undefined;

  return Math.max(1, Math.round(wordCount / PAGE_OUTLINE_WORDS_PER_MINUTE));
}

export function pageReadTimeWords(wordCount: number): PageReadTime | undefined {
  const minutes = pageReadTimeMinutes(wordCount);

  if (minutes === undefined) return undefined;
  const rounded = Math.floor(wordCount);
  const formatted = WORD_COUNT_FORMAT.format(rounded);

  return {
    minutes,
    wordCount: rounded,
    label: `${minutes} min read`,
    detail: `${formatted} ${rounded === 1 ? "word" : "words"}`,
  };
}

export const PAGE_OUTLINE_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_OUTLINE_TYPE)};
  const ASK = ${JSON.stringify(PAGE_OUTLINE_ACT.ASK)};
  const JUMP = ${JSON.stringify(PAGE_OUTLINE_ACT.JUMP)};
  const EVENT_OUTLINE = ${JSON.stringify(PAGE_OUTLINE_EVENT.OUTLINE)};
  const EVENT_CURRENT = ${JSON.stringify(PAGE_OUTLINE_EVENT.CURRENT)};
  const MAX_HEADINGS = ${PAGE_OUTLINE_MAX_HEADINGS};
  const MAX_LABEL = ${PAGE_OUTLINE_MAX_LABEL_CHARS};
  const UNREAD = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "SVG", "TEXTAREA", "SELECT", "OPTION"]);
  const CURRENT_LINE = 0.3;
  const END_SLACK = 2;
  const REVEAL_MARGIN = 16;
  const LANDING_WAIT = 700;
  const SCROLL_QUIET = 150;
  const RELEASES = ["wheel", "touchstart", "pointerdown", "keydown"];

  let elements = [];
  let lastHeadings = [];
  let lastWordCount = 0;
  let lastSignature = "";
  let lastCurrent = null;
  let held = undefined;
  let settled = false;
  let frame = 0;
  let scrollFrame = 0;
  let stopLanding = () => undefined;

  const post = (message) => parent.postMessage(Object.assign({ type: TYPE }, message), "*");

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
      items.push({ key, words, level });
    }
    return { found, items };
  };

  const countWords = (node) => {
    let total = 0;
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const matches = child.data.match(/\\S+/g);
        if (matches !== null) total += matches.length;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toUpperCase();
        if (UNREAD.has(tag) || child.hidden || getComputedStyle(child).display === "none") continue;
        total += countWords(child);
      }
    }
    return total;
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
    const { found, items } = readHeadings(root);
    elements = found;
    const wordCount = countWords(root);
    const current = currentAt();
    const signature = wordCount + "|" + items.map((item) => item.level + ":" + item.words).join("\\n");
    if (force || signature !== lastSignature) {
      lastHeadings = items;
      lastWordCount = wordCount;
      lastSignature = signature;
      lastCurrent = current;
      post({ kind: EVENT_OUTLINE, headings: items, wordCount, current });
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

  const jump = (key, smooth) => {
    const at = Number(key);
    const element = Number.isInteger(at) ? elements[at] : undefined;
    if (element === undefined) return;
    for (let node = element.parentElement; node !== null; node = node.parentElement) {
      if (node.tagName.toUpperCase() === "DETAILS" && !node.open) node.open = true;
    }
    const top = Math.max(0, scrollY + element.getBoundingClientRect().top - REVEAL_MARGIN);
    stopLanding();
    held = at;
    settled = false;
    scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    stopLanding = landAfterScroll(() => {
      settled = true;
    });
    const next = String(at);
    if (next !== lastCurrent) {
      lastCurrent = next;
      post({ kind: EVENT_CURRENT, current: next });
    }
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
      else post({ kind: EVENT_OUTLINE, headings: lastHeadings, wordCount: lastWordCount, current: lastCurrent });
    } else if (ask.act === JUMP && typeof ask.key === "string") {
      jump(ask.key, ask.smooth === true);
    }
  });

  if (document.readyState === "loading") addEventListener("DOMContentLoaded", watch, { once: true });
  else watch();
  addEventListener("load", () => scan(false), { once: true });
  addEventListener(${JSON.stringify(PAGE_THEME_WORN_EVENT)}, () => {
    if (document.readyState !== "loading") soon();
  });
})();`;
